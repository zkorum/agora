<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";

  import {
    ApiRequestError,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import {
    isOrganizationHandleUnavailable,
    organizationHandleAccess,
    saveOrganizationHandle,
  } from "#lib/api/organization-handle.js";
  import {
    denyOrganizationProfileAccess,
    refreshOrganizationHandle,
  } from "#lib/api/organization-management-cache.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getEditorRegistration } from "$state/agora/editor-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { organizationHandle } from "../../../../../shared/src/types/organization-handles.js";
  import EditorDecisionDialog from "./editor-decision-dialog.svelte";
  import OrganizationHandleField from "./organization-handle-field.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  let { organizationSlugId }: { organizationSlugId: string } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const options = $derived(
    organizationHandleAccess({
      organizationSlugId,
      client: session.client,
      getUserId: () => session.userId,
      onSessionError: session.reportSessionError,
    }),
  );
  const access = createQuery(() => options);
  const failed = $derived(showReadRetry(access));
  let draft = $state<{ value: string; expected: string }>();
  let status = $state<
    | "idle"
    | "saving"
    | "checking"
    | "uncertain"
    | "conflict"
    | "failed"
    | "saved"
  >("idle");
  const value = $derived(draft?.value ?? access.data?.organizationHandle ?? "");
  const parsedHandle = $derived(organizationHandle.safeParse(value));
  const dirty = $derived(!!draft && value !== access.data?.organizationHandle);
  const readable = $derived(
    session.userId && (!access.isError || isTransientReadFailure(access.error))
      ? access.data
      : undefined,
  );
  const busy = $derived(status === "saving" || status === "checking");
  const register = getEditorRegistration();
  let continueNavigation = $state.raw<() => void>();
  function clearDeniedDraft() {
    if (access.data !== null) return;
    draft = undefined;
    status = "idle";
    continueNavigation = undefined;
  }
  $effect(clearDeniedDraft);
  function guard() {
    return register?.({
      skipWhenClean: true,
      // Leaving can discard a staged input, not a write already submitted.
      needsDecision: () => !busy && status !== "uncertain" && dirty,
      requestClose(afterClose) {
        continueNavigation = afterClose;
      },
    });
  }
  async function discard() {
    draft = undefined;
    status = "idle";
    const proceed = continueNavigation;
    continueNavigation = undefined;
    await tick();
    proceed?.();
  }
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  function edit(value: string) {
    if (!access.data) return;
    draft = {
      value,
      expected: draft?.expected ?? access.data.organizationHandle,
    };
    status = "idle";
  }
  function confirmed() {
    draft = undefined;
    status = "saved";
  }
  async function check() {
    const user = session.userId;
    const pending = draft;
    if (!user || !pending) return;
    const active = () =>
      mounted && session.userId === user && draft === pending;
    status = "checking";
    await cache.cancelQueries({ queryKey: options.queryKey, exact: true });
    if (!active()) return;
    const observed = await access.refetch();
    if (!active() || observed.data === null) return;
    if (observed.isError || !observed.data) {
      status = "uncertain";
      return;
    }
    if (observed.data.organizationHandle === pending.value) {
      confirmed();
    } else {
      draft = { ...pending, expected: observed.data.organizationHandle };
      status = "conflict";
    }
    if (observed.data.organizationHandle !== pending.expected)
      await refreshOrganizationHandle({
        cache,
        userId: user,
        organizationSlugId,
        organizationHandle: observed.data.organizationHandle,
      });
  }
  async function save() {
    const client = session.client;
    const user = session.userId;
    const pending = draft;
    const filter = { queryKey: options.queryKey, exact: true };
    const activeEditor = () =>
      mounted &&
      user === session.userId &&
      draft === pending &&
      !!cache.getQueryData(filter.queryKey);
    if (
      !draft ||
      !dirty ||
      !parsedHandle.success ||
      !client ||
      !user ||
      busy ||
      status === "uncertain"
    )
      return;
    status = "saving";
    let data;
    try {
      data = await saveOrganizationHandle({
        client,
        getUserId: () => session.userId,
        body: {
          organizationSlugId,
          expectedHandle: draft.expected,
          organizationHandle: parsedHandle.data,
        },
      });
    } catch (error) {
      if (user !== session.userId) return;
      session.reportSessionError(error);
      if (isOrganizationHandleUnavailable(error)) {
        denyOrganizationProfileAccess({
          cache,
          userId: user,
          organizationSlugId,
        });
        return;
      }
      if (!activeEditor()) return;
      if (
        isUncertainWrite(error) ||
        (error instanceof ApiRequestError &&
          error.failure.kind === "http" &&
          error.failure.status === 409)
      ) {
        await check();
      } else {
        status = "failed";
        await access.refetch();
      }
      return;
    }
    if (user !== session.userId) return;
    // A background read that started before the commit cannot confirm its result.
    await cache.cancelQueries(filter);
    if (user !== session.userId) return;
    if (activeEditor()) {
      cache.setQueryData(filter.queryKey, data);
      confirmed();
    } else {
      void cache.invalidateQueries(filter);
    }
    await refreshOrganizationHandle({
      cache,
      userId: user,
      organizationSlugId,
      organizationHandle: data.organizationHandle,
    });
  }
</script>

<section class="min-w-0" aria-label={m.org_edit_handle()}>
  {#if failed && status !== "uncertain" && status !== "checking"}
    <div class="mb-4 flex flex-wrap items-center gap-2">
      <p role="status">{m.authoring_action_failed()}</p>
      <Button
        variant="neutral"
        size="control"
        loading={access.isFetching}
        onclick={() => void access.refetch({ cancelRefetch: false })}
        >{m.auth_retry()}</Button
      >
    </div>
  {/if}
  {#if readable}
    <form
      {@attach guard}
      class="grid grid-cols-1 gap-4"
      onsubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <OrganizationHandleField
        {value}
        onedit={edit}
        invalid={!!draft && !parsedHandle.success}
        disabled={busy || status === "uncertain"}
      />
      {#if status !== "uncertain"}
        {#if dirty}
          <p
            role="status"
            class="
              flex items-start gap-2 rounded-lg bg-yellow-lightest p-3 text-sm
              text-yellow-darkest
            "
          >
            <span
              class="mt-0.5 icon-[lucide--triangle-alert] size-4 shrink-0"
              aria-hidden="true"
            ></span>
            {m.org_handle_rename_warning()}
          </p>
        {/if}
        {#if status === "conflict"}<p
            role="status"
            class="text-sm text-red-darkest"
            >{m.org_handle_conflict({
              handle: readable.organizationHandle,
            })}</p
          >
        {:else if status === "failed"}<p
            role="status"
            class="text-sm text-red-darkest">{m.authoring_action_failed()}</p
          >
        {/if}
        {#if status === "saved"}
          <p
            role="status"
            class="flex items-center gap-2 text-sm text-primary-dark"
          >
            <span
              class="icon-[lucide--check] size-4 shrink-0"
              aria-hidden="true"
            ></span>
            {m.org_handle_saved()}
          </p>
        {:else if dirty || busy}
          <Button
            type="submit"
            size="control"
            variant="solid"
            class="
              max-w-full justify-self-end
              max-sm:w-full
            "
            loading={busy}
            disabled={!dirty || !parsedHandle.success}
          >
            <span class="whitespace-normal">{m.org_save_handle()}</span>
          </Button>
        {/if}
      {/if}
    </form>
  {:else if access.data === undefined && !failed}
    <Skeleton class="h-20 w-full" />
  {/if}
  {#if status === "uncertain" && access.data !== null}
    <div class="mt-4 grid justify-items-start gap-3">
      <p role="status" class="text-sm">{m.org_handle_uncertain()}</p>
      <Button
        type="button"
        size="control"
        variant="neutral"
        onclick={() => void check()}>{m.auth_retry()}</Button
      >
    </div>
  {/if}
</section>
<EditorDecisionDialog
  mode={continueNavigation ? "discard" : undefined}
  dir={getTextDirection()}
  oncancel={() => (continueNavigation = undefined)}
  onresolve={discard}
/>
