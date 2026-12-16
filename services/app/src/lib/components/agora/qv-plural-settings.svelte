<script lang="ts">
  import {
    createQuery,
    replaceEqualDeep,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import { publishedQvSetupOptions } from "#lib/api/published-qv.js";
  import {
    confirmQvPluralSave,
    invalidateQvPluralResults,
    markQvPluralUnavailable,
    qvPluralManagementOptions,
    type QvPluralReceipt,
    type QvPluralSave,
    qvPluralUnavailable,
    refreshPluralMappings,
    submitQvPlural,
  } from "#lib/api/qv-plural-management.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import Button from "$ui/shared/button.svelte";

  import ActivityReadFeedback from "./activity-read-feedback.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import {
    getPublishedPreviewSettings,
    getPublishedSettingsOpening,
  } from "./published-preview-settings.svelte.js";
  import {
    type QvPluralDraft,
    qvPluralDraft,
    qvPluralMatches,
  } from "./qv-plural-draft.js";
  import QvPluralEditor from "./qv-plural-editor.svelte";

  let {
    conversationSlugId,
    userId,
  }: {
    conversationSlugId: string;
    userId: string;
  } = $props();

  interface Submission {
    kind: "submit";
    revision: number;
    requestId: string;
    previousRequestId: string | undefined;
  }
  type Unconfirmed =
    | { kind: "check"; body: QvPluralReceipt }
    | { kind: "submit"; submitted: Submission; conflict: boolean };
  type Outcome = "saved" | "changed" | "failed";
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const scope = $derived({
    client: session.client,
    getUserId: () => session.userId,
    userId,
    conversationSlugId,
    locale: getDisplayLocale(),
    onSessionError: session.reportSessionError,
  });
  const options = $derived(qvPluralManagementOptions(scope));
  const query = createQuery(() => options);
  const configuration = $derived(
    session.userId === userId &&
      query.data !== "unavailable" &&
      (!query.isError || isTransientReadFailure(query.error))
      ? query.data
      : undefined,
  );
  const kept = getPublishedPreviewSettings().plural;
  const opening = getPublishedSettingsOpening();
  let edit = $state.raw(kept.current);
  let busy = $state(false);
  const draft = $derived(
    edit?.draft ?? (configuration && qvPluralDraft(configuration)),
  );
  const staleDraft = $derived(
    edit !== undefined &&
      configuration !== undefined &&
      (edit.revision !== configuration.revision ||
        edit.draft.expectedSourceVersion !== configuration.sourceVersion),
  );
  let unconfirmed = $state.raw<Unconfirmed>();
  onDestroy(
    opening.register({
      dirty: () => replaceEqualDeep(kept.current, edit) !== kept.current,
      busy: () => busy,
      canKeep: () => !busy && !unconfirmed && !staleDraft,
      keep: () => {
        kept.set(edit);
      },
    }),
  );
  let retrySubmission: Submission | undefined;
  let outcome = $state<Outcome>();
  let mounted = true;
  const controller = new AbortController();
  onDestroy(() => {
    mounted = false;
    controller.abort();
    busy = false;
  });
  const active = (key: readonly unknown[]) =>
    mounted &&
    session.userId === userId &&
    options.queryKey.every((part, index) => part === key[index]);

  function changeDraft(next: QvPluralDraft) {
    if (!configuration || busy || unconfirmed || staleDraft) return;
    edit = !qvPluralMatches({ configuration, draft: next })
      ? { revision: configuration.revision, draft: next }
      : undefined;
    outcome = undefined;
  }

  function discard() {
    edit = undefined;
    outcome = undefined;
  }

  async function checkSubmission({
    submitted,
    conflict,
  }: Extract<Unconfirmed, { kind: "submit" }>) {
    const { queryKey } = options;
    busy = true;
    try {
      // Don't join an in-flight poll started before the attempted write.
      await cache.cancelQueries({ queryKey, exact: true });
      if (!active(queryKey)) return;
      const { data } = await query.refetch({ throwOnError: true });
      if (!active(queryKey) || !data || data === "unavailable") return;
      if (data.latestRequestId === submitted.requestId) {
        unconfirmed = undefined;
        retrySubmission = undefined;
      } else if (
        conflict ||
        data.revision > submitted.revision ||
        data.latestRequestId !== submitted.previousRequestId
      ) {
        unconfirmed = undefined;
        retrySubmission = undefined;
        outcome = "changed";
      } else if (data.revision === submitted.revision) {
        unconfirmed = undefined;
        // A delayed submission may still arrive after this read. Reuse its ID
        // only if the facilitator explicitly presses Calculate again.
        retrySubmission = submitted;
        outcome = "failed";
      }
    } catch {
      // The write may have committed; keep its identifying data for Check again.
    } finally {
      if (active(queryKey)) busy = false;
    }
  }

  async function write(
    submitted:
      | Submission
      | { kind: "save"; body: QvPluralSave }
      | Extract<Unconfirmed, { kind: "check" }>,
  ) {
    const client = session.client;
    const { queryKey } = options;
    if (
      !client ||
      busy ||
      (submitted.kind !== "check" && (unconfirmed || query.isError)) ||
      !active(queryKey)
    )
      return;
    busy = true;
    outcome = undefined;
    try {
      if (submitted.kind !== "submit") {
        const { saveId, closeMappingSlugIds } = submitted.body;
        const { saved, configuration: updated } = await confirmQvPluralSave({
          client,
          attempt: submitted,
          signal: controller.signal,
          active: () => active(queryKey),
          onReadError: (error) => {
            if (!active(queryKey)) return;
            session.reportSessionError(error);
            if (qvPluralUnavailable(error))
              void markQvPluralUnavailable({ cache, queryKey });
          },
        });
        if (!active(queryKey)) return;
        if (!saved) {
          // A negative receipt may precede a delayed commit. Keep the draft
          // locked: Check again has no request body capable of replaying it.
          unconfirmed = {
            kind: "check",
            body: { conversationSlugId, saveId, closeMappingSlugIds },
          };
          return;
        }
        unconfirmed = undefined;
        retrySubmission = undefined;
        kept.set(undefined);
        discard();
        outcome = "saved";
        invalidateQvPluralResults({ cache, conversationSlugId });
        refreshPluralMappings({
          cache,
          userId,
          setupKey: publishedQvSetupOptions(scope).queryKey,
          slugs: updated?.closedMappingSlugIds ?? closeMappingSlugIds,
        });
        await cache.cancelQueries({ queryKey, exact: true });
        if (!active(queryKey) || cache.getQueryData(queryKey) === "unavailable")
          return;
        if (updated) cache.setQueryData(queryKey, updated);
        else await query.refetch();
        return;
      }
      const data = await submitQvPlural({
        client,
        body: {
          conversationSlugId,
          expectedRevision: submitted.revision,
          requestId: submitted.requestId,
        },
      });
      if (!active(queryKey)) return;
      await cache.cancelQueries({ queryKey, exact: true });
      if (!active(queryKey) || cache.getQueryData(queryKey) === "unavailable")
        return;
      cache.setQueryData(queryKey, data);
      if (data.batchStatus === "ready")
        invalidateQvPluralResults({ cache, conversationSlugId });
      retrySubmission = undefined;
    } catch (error) {
      if (active(queryKey)) session.reportSessionError(error);
      if (qvPluralUnavailable(error)) {
        if (session.userId === queryKey[1])
          await markQvPluralUnavailable({ cache, queryKey });
        return;
      }
      if (!active(queryKey)) return;
      const conflict = hasHttpStatus(error, 409);
      if (
        submitted.kind === "submit" &&
        (conflict || isUncertainWrite(error))
      ) {
        const recovery = {
          kind: "submit",
          submitted,
          conflict,
        } satisfies Unconfirmed;
        unconfirmed = recovery;
        await checkSubmission(recovery);
      } else if (conflict) {
        outcome = "changed";
        await cache.cancelQueries({ queryKey, exact: true });
        if (active(queryKey)) await query.refetch();
      } else {
        outcome = "failed";
      }
    } finally {
      if (active(queryKey)) busy = false;
    }
  }

  const batchMessage = $derived.by(() => {
    switch (configuration?.batchStatus) {
      case "queued":
        return m.plural_batch_pending();
      case "ready":
        return m.plural_batch_ready();
      case "superseded":
        return m.plural_batch_superseded();
      case "failed":
        return m.plural_batch_failed();
      case undefined:
        return undefined;
    }
  });
</script>

<section class="grid min-w-0 gap-3 border-t border-sky-lighter pt-4">
  <h2 class="text-base font-semibold">{m.plural_voting()}</h2>
  {#if configuration && draft}
    <QvPluralEditor
      {configuration}
      {draft}
      dirty={!!edit}
      disabled={busy ||
        unconfirmed !== undefined ||
        staleDraft ||
        query.isError}
      onchange={changeDraft}
      onsave={(closeMappingSlugIds: string[]) => {
        if (edit && !staleDraft)
          void write({
            kind: "save",
            body: {
              conversationSlugId,
              expectedRevision: edit.revision,
              saveId: crypto.randomUUID(),
              closeMappingSlugIds,
              ...edit.draft,
              choices: edit.draft.choices.map((choice) => ({
                ...choice,
                label: choice.label.trim(),
              })),
            },
          });
      }}
      onsubmit={() => {
        if (
          !edit &&
          configuration.canSubmit &&
          configuration.batchStatus !== "queued"
        )
          void write(
            retrySubmission?.revision === configuration.revision
              ? retrySubmission
              : {
                  kind: "submit",
                  revision: configuration.revision,
                  requestId: crypto.randomUUID(),
                  previousRequestId: configuration.latestRequestId,
                },
          );
      }}
    />
    {#if edit && !busy && !unconfirmed && !staleDraft}
      <p class="text-sm text-ink-light" role="status">
        {m.plural_settings_preview()}
      </p>
    {/if}
    {#if batchMessage}
      <p role="status">{batchMessage}</p>
    {/if}
    {#if configuration.enabled && configuration.choices.length && !configuration.canSubmit && !query.isError}
      <p>{m.plural_wait_for_tally()}</p>
      <Button
        class="justify-self-start"
        variant="quiet"
        loading={query.isFetching}
        disabled={busy || unconfirmed !== undefined}
        onclick={() => void query.refetch()}
        >{m.project_create_check_again()}</Button
      >
    {/if}
  {:else if query.data === "unavailable"}
    <p role="status">{m.participant_conversation_not_found()}</p>
  {/if}
  {#if unconfirmed && query.data !== "unavailable"}
    <p role="status"
      >{unconfirmed.kind === "check"
        ? m.project_settings_save_unconfirmed()
        : m.plural_submit_unconfirmed()}</p
    >
    <Button
      class="justify-self-start"
      variant="neutral"
      loading={busy}
      onclick={() => {
        if (!unconfirmed || busy) return;
        if (unconfirmed.kind === "check") void write(unconfirmed);
        else void checkSubmission(unconfirmed);
      }}>{m.project_create_check_again()}</Button
    >
  {:else}
    <ActivityReadFeedback
      {query}
      message={m.conversation_settings_load_error()}
    />
  {/if}
  {#if staleDraft && !unconfirmed}
    <p role="status">{m.plural_settings_changed()}</p>
    <Button class="justify-self-start" variant="neutral" onclick={discard}
      >{m.project_settings_use_saved()}</Button
    >
  {:else if outcome}
    <p role="status"
      >{outcome === "saved"
        ? m.plural_settings_saved()
        : outcome === "changed"
          ? m.plural_configuration_refresh()
          : m.authoring_action_failed()}</p
    >
  {/if}
</section>
