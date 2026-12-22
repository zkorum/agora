<script lang="ts">
  import {
    createQuery,
    skipToken,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { onDestroy, tick, untrack } from "svelte";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import { postApiV1OrganizationHandleSuggest } from "#lib/api/generated/sdk.gen.js";
  import {
    type OrganizationCreationCheck,
    storePendingOrganizationCreation,
    submitOrganizationCreation,
  } from "#lib/api/organization-creation.js";
  import { organizationMembershipsKey } from "#lib/api/organization-management-cache.js";
  import { organizationMembershipsQueryOptions } from "#lib/api/organization-roster.js";
  import { projectCreationOptionsKey } from "#lib/api/project-creation.js";
  import { safeReadRetry, showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import {
    getLocale,
    getTextDirection,
    type Locale,
    locales,
  } from "#lib/paraglide/runtime.js";
  import { browser } from "$app/env";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { exploreOrganizationHref } from "$logic/agora/participant-paths.js";
  import {
    displayLanguageCode,
    getDisplayLanguageItems,
  } from "$logic/shared/display-language.js";
  import AdaptiveSingleSelect from "$ui/shared/adaptive-single-select.svelte";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Field from "$ui/shared/field.svelte";
  import Spinner from "$ui/shared/spinner.svelte";

  import { throwIfAborted } from "../../../../../shared/src/browser/abort.js";
  import { MAX_LENGTH_NAME_CREATOR } from "../../../../../shared/src/shared.js";
  import { generateRandomSlugId } from "../../../../../shared/src/slugId.js";
  import { organizationHandleFromName } from "../../../../../shared/src/types/organization-creation.js";
  import { organizationHandle } from "../../../../../shared/src/types/organization-handles.js";
  import OrganizationHandleField from "./organization-handle-field.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    open = $bindable(),
    pending = $bindable(),
    userId: accountId,
    projectPrerequisite = false,
    oncreated,
  }: {
    open: boolean;
    pending: string | undefined;
    userId: string;
    projectPrerequisite?: boolean;
    oncreated: (organizationSlugId: string) => void;
  } = $props();

  const session = getProjectManagementSession();
  const userId = untrack(() => accountId);
  const cache = useQueryClient();
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  const active = () => mounted && open && session.userId === userId;

  const id = $props.id();
  let formOpen = $state(false);
  let submitting = $state(false);
  let checking = $state(false);
  let check = $state<OrganizationCreationCheck>("idle");
  let occupiedId: string | undefined;
  const busy = $derived(checking || submitting);
  let displayName = $state("");
  let customHandle = $state<string>();
  let rejected = $state<{ base: string; handle: string }>();
  const candidate = $derived(
    customHandle ??
      (displayName.trim() ? organizationHandleFromName(displayName) : ""),
  );
  const validHandle = $derived(organizationHandle.safeParse(candidate).success);
  const suggestion = createQuery(() => {
    const { client } = session;
    const base = candidate;
    return {
      queryKey: ["organization-handle-suggestion", userId, base],
      meta: { privateResultsUserId: userId },
      gcTime: 0,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      ...safeReadRetry,
      queryFn:
        client && validHandle && session.userId === userId
          ? async ({ signal }) => {
              // Only send a candidate once typing has paused.
              await new Promise<void>((resolve) => setTimeout(resolve, 300));
              throwIfAborted(signal);
              const { data } = await postApiV1OrganizationHandleSuggest({
                client,
                signal,
                body: { organizationHandle: base },
                throwOnError: true,
              });
              return data.organizationHandle;
            }
          : skipToken,
    };
  });
  const rejectedHandle = $derived(
    rejected?.base === candidate ? rejected.handle : undefined,
  );
  const handle = $derived(
    rejectedHandle ?? customHandle ?? suggestion.data ?? candidate,
  );
  const taken = $derived(
    rejectedHandle === handle ||
      (!!suggestion.data && suggestion.data !== handle),
  );
  const preview = $derived(
    browser && validHandle
      ? new URL(exploreOrganizationHref(handle), location.origin).href
      : undefined,
  );
  function editHandle(value: string) {
    customHandle = value;
    rejected = undefined;
  }
  let language = $state<Locale | undefined>(getLocale());
  let checkButton = $state<HTMLButtonElement | null>(null);
  const languages = $derived(
    getDisplayLanguageItems({ codes: locales, displayLocale: getLocale() }),
  );
  const canRetry = $derived(check === "retry");
  const canCreate = $derived(
    !busy &&
      !!displayName.trim() &&
      validHandle &&
      !taken &&
      !suggestion.isFetching &&
      !!language,
  );
  const showForm = $derived(
    check !== "unavailable" &&
      (canRetry ||
        submitting ||
        ((!projectPrerequisite || formOpen) && !pending)),
  );

  function setPending(next: string | undefined) {
    pending = next;
    storePendingOrganizationCreation({ userId, pending: next });
  }

  async function confirmed({
    organizationSlugId,
    membershipsFresh,
  }: {
    organizationSlugId: string;
    membershipsFresh: boolean;
  }) {
    if (!active()) return;
    setPending(undefined);
    if (!membershipsFresh)
      void cache.invalidateQueries({
        queryKey: organizationMembershipsKey(userId),
      });
    const options = {
      queryKey: [projectCreationOptionsKey, userId],
      exact: true,
    };
    await cache.cancelQueries(options);
    if (!active()) return;
    void cache.invalidateQueries(options);
    oncreated(organizationSlugId);
  }

  async function checkOutcome(organizationSlugId: string) {
    check = "idle";
    const options = organizationMembershipsQueryOptions({
      client: session.client,
      getUserId: () => (active() ? userId : undefined),
      locale: getDisplayLocale(),
      onSessionError: session.reportSessionError,
    });
    try {
      await cache.cancelQueries({ queryKey: options.queryKey, exact: true });
      if (!active()) return;
      const memberships = await cache.query({ ...options, staleTime: 0 });
      if (!active()) return;
      if (!memberships) {
        check = "failed";
      } else if (
        memberships.organizations.some(
          (org) => org.organizationSlugId === organizationSlugId,
        )
      ) {
        await confirmed({ organizationSlugId, membershipsFresh: true });
      } else if (occupiedId === organizationSlugId) {
        // This ID is occupied and the primary confirms no current membership.
        setPending(undefined);
        check = "unavailable";
      } else {
        // A missing membership is not proof that the write failed. An explicit
        // retry must use the same unique organization ID.
        check = "retry";
      }
    } catch {
      if (active()) check = "failed";
    }
  }

  async function checkPending() {
    if (!pending || busy || !active() || !session.client) return;
    checking = true;
    try {
      await checkOutcome(pending);
    } finally {
      checking = false;
    }
  }

  async function openForm() {
    formOpen = true;
    await tick();
    document.getElementById(`${id}-name`)?.focus();
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const { client } = session;
    if (!client || !active() || !showForm || !canCreate || !language) return;
    const existing = pending;
    if (existing && !canRetry) return;
    const organizationSlugId = existing ?? generateRandomSlugId(16);
    submitting = true;
    check = "idle";
    setPending(organizationSlugId);
    try {
      await submitOrganizationCreation({
        client,
        body: {
          organizationSlugId,
          displayName: displayName.trim(),
          organizationHandle: handle,
          defaultLanguageCode: displayLanguageCode(language),
        },
      });
      await confirmed({ organizationSlugId, membershipsFresh: false });
    } catch (error) {
      if (!active()) return;
      if (hasHttpStatus(error, 422)) {
        // The choice was claimed after the preview. Keep it visible and let
        // the user accept a new suggestion before attempting another write.
        if (!existing) setPending(undefined);
        check = existing ? "retry" : "idle";
        rejected = { base: candidate, handle };
        void suggestion.refetch();
      } else if (hasHttpStatus(error, 409) || isUncertainWrite(error)) {
        if (hasHttpStatus(error, 409)) occupiedId = organizationSlugId;
        await checkOutcome(organizationSlugId);
      } else {
        if (!existing) setPending(undefined);
        session.reportSessionError(error);
        check = "failed";
      }
    } finally {
      submitting = false;
    }
    await tick();
    if (active() && rejectedHandle)
      document.getElementById(`${id}-handle`)?.focus();
    else if (active() && pending) checkButton?.focus();
  }
</script>

<svelte:window ononline={checkPending} />

<Dialog
  bind:open
  title={check === "unavailable"
    ? m.org_public_unavailable()
    : showForm
      ? m.org_create()
      : pending
        ? m.org_create_check_title()
        : m.project_create_organization_first()}
  description={check === "unavailable"
    ? undefined
    : showForm
      ? m.org_create_public()
      : pending
        ? m.org_create_check_description()
        : m.project_create_organization_first_description()}
  closeLabel={m.workspace_dialog_close()}
  closeDisabled={busy}
  contentProps={{
    // The parent restores the opener, the refreshed picker or the project draft.
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
    },
    onOpenAutoFocus: (event: Event) => {
      if (!showForm) return;
      event.preventDefault();
      document.getElementById(`${id}-name`)?.focus();
    },
  }}
>
  {#if showForm}
    <form {id} onsubmit={submit} class="flex flex-col gap-4">
      <Field
        label={m.org_name()}
        bind:value={displayName}
        inputProps={{
          id: `${id}-name`,
          dir: "auto",
          disabled: busy,
          required: true,
          maxlength: MAX_LENGTH_NAME_CREATOR,
        }}
      />
      <OrganizationHandleField
        id={`${id}-handle`}
        value={handle}
        onedit={editHandle}
        disabled={busy}
        invalid={!!handle && !validHandle}
        {taken}
      >
        {#snippet footerAction()}
          <div
            id={`${id}-handle-preview`}
            class="grid min-w-0 gap-1 text-xs text-ink-light"
            role="status"
          >
            {#if taken && suggestion.data && suggestion.data !== handle}
              {@const alternative = suggestion.data}
              <Button
                variant="ghost"
                size="control"
                class="
                  max-w-full justify-self-start wrap-anywhere whitespace-normal
                "
                disabled={busy}
                onclick={() => {
                  editHandle(alternative);
                  document.getElementById(`${id}-handle`)?.focus();
                }}>{m.org_handle_use({ handle: `@${alternative}` })}</Button
              >
            {:else if preview && !taken}
              <div class="flex min-w-0 items-center gap-1.5">
                {#if suggestion.isFetching}
                  <Spinner size={14} />
                {:else if suggestion.isSuccess}
                  <span
                    class="
                      icon-[lucide--check] size-4 shrink-0 text-green-darkest
                    "
                    aria-hidden="true"
                  ></span>
                {/if}
                <bdi dir="ltr" class="wrap-anywhere">{preview}</bdi>
              </div>
            {/if}
            {#if validHandle && showReadRetry(suggestion)}
              <div class="flex flex-wrap items-center gap-2">
                {m.org_handle_unchecked()}
                <Button
                  variant="ghost"
                  size="sm"
                  loading={suggestion.isFetching}
                  disabled={busy}
                  onclick={() => void suggestion.refetch()}
                  >{m.auth_retry()}</Button
                >
              </div>
            {/if}
          </div>
        {/snippet}
      </OrganizationHandleField>
      <AdaptiveSingleSelect
        dir={getTextDirection()}
        label={m.org_create_language()}
        placeholder={m.org_create_language()}
        items={languages}
        bind:value={language}
        required
        disabled={busy}
      />
    </form>
  {/if}
  {#if check === "failed"}
    <p role="status"
      >{pending ? m.org_create_check_unavailable() : m.org_create_failed()}</p
    >
  {/if}
  {#if canRetry}
    <p role="status">{m.org_create_not_found()}</p>
  {/if}
  {#snippet footer()}
    <Button variant="neutral" disabled={busy} onclick={() => (open = false)}>
      {pending || check === "unavailable"
        ? m.workspace_dialog_close()
        : m.project_create_cancel()}
    </Button>
    {#if showForm}
      {#if canRetry}
        <Button
          variant="quiet"
          loading={busy && !submitting}
          disabled={submitting}
          onclick={checkPending}>{m.project_create_check_again()}</Button
        >
      {/if}
      <Button
        variant="solid"
        type="submit"
        form={id}
        loading={submitting}
        disabled={!canCreate}
      >
        {m.org_create()}
      </Button>
    {:else if pending}
      <Button
        variant="solid"
        bind:ref={checkButton}
        loading={busy}
        onclick={checkPending}>{m.project_create_check_again()}</Button
      >
    {:else if check !== "unavailable"}
      <Button variant="solid" onclick={openForm}>{m.org_create()}</Button>
    {/if}
  {/snippet}
</Dialog>
