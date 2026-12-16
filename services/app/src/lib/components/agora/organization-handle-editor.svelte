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
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { exploreOrganizationHref } from "$logic/agora/participant-paths.js";
  import { getEditorRegistration } from "$state/agora/editor-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { organizationHandle } from "../../../../../shared/src/types/organization-handles.js";
  import EditorDecisionDialog from "./editor-decision-dialog.svelte";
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
      needsDecision: () =>
        !busy &&
        status !== "uncertain" &&
        !!draft &&
        value !== access.data?.organizationHandle,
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

<Panel title={m.org_edit_handle()}>
  {#if access.isError && status !== "uncertain" && status !== "checking"}
    <p role="status">{m.authoring_action_failed()}</p>
    <Button onclick={() => void access.refetch()}>{m.auth_retry()}</Button>
  {/if}
  {#if !session.userId || access.data === null}
    <p role="status">{m.org_unavailable()}</p>
  {:else if access.data && (!access.isError || isTransientReadFailure(access.error))}
    <form
      {@attach guard}
      class="grid gap-3"
      onsubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Field
        label={m.org_handle()}
        bind:value={() => value, edit}
        inputProps={{
          required: true,
          maxlength: organizationHandle.maxLength ?? undefined,
          pattern: "(?=.*[a-z0-9])[a-z0-9_]+(?:\\x2d[a-z0-9_]+)*",
          dir: "ltr",
          disabled: busy || status === "uncertain",
          autocapitalize: "none",
          spellcheck: false,
        }}
      >
        {#snippet footerAction()}
          {#if access.data}
            <Button
              variant="unstyled"
              href={exploreOrganizationHref(access.data.organizationHandle)}
              target="_blank"
              rel="noopener noreferrer"
              title={m.org_view_public()}
              class="
                inline-flex min-w-0 items-center gap-1 text-sm font-medium
                text-primary-dark
                hover:underline
              "
            >
              <bdi dir="ltr" class="wrap-anywhere"
                >@{access.data.organizationHandle}</bdi
              >
              <span
                class="icon-[lucide--external-link] size-4 shrink-0"
                aria-hidden="true"
              ></span>
            </Button>
          {/if}
        {/snippet}
      </Field>
      {#if status !== "uncertain"}
        {#if draft && value !== access.data.organizationHandle}
          <p role="status" class="text-sm">{m.org_handle_rename_warning()}</p>
        {/if}
        {#if status === "conflict"}<p role="status"
            >{m.org_handle_conflict({
              handle: access.data.organizationHandle,
            })}</p
          >
        {:else if status === "failed"}<p role="status"
            >{m.authoring_action_failed()}</p
          >
        {:else if status === "saved"}<p role="status">{m.org_handle_saved()}</p
          >{/if}
        <Button
          type="submit"
          loading={busy}
          disabled={!draft || value === access.data.organizationHandle}
          >{m.conversation_settings_save()}</Button
        >
      {/if}
    </form>
  {:else if !access.isError}<Skeleton class="h-20 w-full" />{/if}
  {#if status === "uncertain" && access.data !== null}
    <p role="status">{m.org_handle_uncertain()}</p>
    <Button type="button" onclick={() => void check()}>{m.auth_retry()}</Button>
  {/if}
</Panel>
<EditorDecisionDialog
  mode={continueNavigation ? "discard" : undefined}
  dir={getTextDirection()}
  oncancel={() => (continueNavigation = undefined)}
  onresolve={discard}
/>
