<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import {
    deletionReviewOptions,
    type DeletionTarget,
  } from "#lib/api/workspace-deletion.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import SettingsDangerZone from "$ui/agora/settings-danger-zone.svelte";
  import Button from "$ui/shared/button.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";

  import { getProjectManagementSession } from "./project-management-session.js";
  import {
    deletionDialogHost,
    getDeletionDialog,
  } from "./workspace-deletion-context.js";

  let {
    userId,
    target,
    disabled = false,
  }: { userId: string; target: DeletionTarget; disabled?: boolean } = $props();
  const dialog = getDeletionDialog();
  deletionDialogHost.register();
  const session = getProjectManagementSession();
  const blockedReasonId = $props.id();
  const review = createQuery(() =>
    deletionReviewOptions({
      client: session.client,
      userId,
      target,
      locale: getDisplayLocale(),
      current: () => session.userId === userId,
      onSessionError: session.reportSessionError,
    }),
  );
  const confirmed = $derived(
    !review.isError || isTransientReadFailure(review.error)
      ? review.data
      : undefined,
  );
</script>

{#if review.isPending || review.isError || (confirmed && confirmed.kind !== "removed")}
  <SettingsDangerZone>
    {#if showReadRetry(review)}
      <ReadRetry
        message={m.deletion_review_load_failed()}
        label={m.project_create_retry()}
        loading={review.isFetching}
        retry={() => void review.refetch({ cancelRefetch: false })}
      />
    {:else if review.isPending}
      <p role="status">{m.selector_loading()}</p>
    {/if}
    {#if confirmed?.kind === "blocked"}
      <p id={blockedReasonId}>{m.project_delete_blocked()}</p>
      <Button
        variant="danger"
        size="control"
        disabled
        aria-describedby={blockedReasonId}
      >
        {m.project_delete_action()}
      </Button>
    {:else if confirmed && "reviewToken" in confirmed}
      <Button
        variant="danger"
        size="control"
        disabled={disabled || review.isError}
        aria-haspopup="dialog"
        onclick={() => {
          dialog.open(target);
        }}
      >
        {target.kind === "project"
          ? m.project_delete_action()
          : target.kind === "draft"
            ? m.participant_statement_draft_discard()
            : m.conversation_delete_action()}
      </Button>
    {/if}
  </SettingsDangerZone>
{/if}
