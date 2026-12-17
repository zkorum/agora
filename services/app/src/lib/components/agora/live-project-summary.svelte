<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";

  import { projectAttributionOptions } from "#lib/api/project-attributions.js";
  import {
    clearUnavailableProjectSettings,
    isProjectSettingsUnavailable,
  } from "#lib/api/project-management-settings.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import { SessionChangedError } from "#lib/api/session-changed-error.js";
  import * as m from "#lib/paraglide/messages.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import RichTextDisplay from "$ui/agora/rich-text-display.svelte";
  import Button from "$ui/shared/button.svelte";
  import ExpandableText from "$ui/shared/expandable-text.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { throwIfAborted } from "../../../../../shared/src/browser/abort.js";
  import ParticipantCreditMark from "./participant-credit-mark.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import type { ProjectSettingsLink } from "./project-settings-target.js";

  let {
    projectSlugId,
    body,
    userId,
    editField,
  }: {
    projectSlugId: string;
    body: string;
    userId: string;
    editField: ProjectSettingsLink;
  } = $props();

  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const client = $derived(
    session.userId === userId ? session.client : undefined,
  );
  const credits = createQuery(() =>
    projectAttributionOptions({
      client,
      projectSlugId,
      enabled: !!client,
      queryKey: ["project-attributions", userId, projectSlugId, "edit"],
      verifyScope(signal) {
        throwIfAborted(signal);
        if (session.userId !== userId) throw new SessionChangedError();
      },
      onError(error) {
        session.reportSessionError(error);
        if (!isProjectSettingsUnavailable(error)) return false;
        clearUnavailableProjectSettings({ cache, userId, projectSlugId });
        return true;
      },
    }),
  );
  const attributions = $derived(
    !credits.isError || isTransientReadFailure(credits.error)
      ? credits.data?.attributions
      : undefined,
  );
  const firstCredit = $derived.by(() => {
    const first = attributions?.[0];
    if (!first) return;
    return {
      name: first.displayName,
      image: first.source === "external" ? first.imageUrl : undefined,
    };
  });
</script>

{#if body}
  <div
    class="
      relative isolate min-h-8 w-fit max-w-full min-w-0 rounded-lg pe-8
      text-base/6
      focus-within:bg-sky-lightest
      hover:bg-sky-lightest
    "
  >
    <ExpandableText
      lines={3}
      class="max-w-[76ch]"
      contentClass="[&_a]:relative [&_a]:z-1"
    >
      <RichTextDisplay html={body} />
    </ExpandableText>
    {@render editField("description", m.project_create_body())}
  </div>
{:else}
  {@render editField(
    "description",
    m.project_create_body(),
    m.conversation_settings_add_description(),
  )}
{/if}
{#if attributions && firstCredit}
  {#snippet publicCredits()}
    <ParticipantCreditMark size="compact" credit={firstCredit} />
    <bdi class="min-w-0 text-sm wrap-anywhere text-ink-light">
      {attributions.length === 1
        ? firstCredit.name
        : m.project_workspace_organizations_summary({
            name: firstCredit.name,
            count: formatExactAmount(attributions.length - 1),
          })}
    </bdi>
  {/snippet}
  {@render editField("credits", m.project_create_credits(), publicCredits)}
{:else if attributions}
  {@render editField(
    "credits",
    m.project_create_credits(),
    m.project_create_add_credit(),
  )}
{:else if credits.isPending && !showReadRetry(credits)}
  <Skeleton class="h-5 w-32" />
{/if}
{#if showReadRetry(credits)}
  <div class="flex flex-wrap items-center gap-2 text-sm">
    <span role="status">{m.project_credits_read_failed()}</span>
    <Button
      variant="quiet"
      size="control"
      loading={credits.isFetching}
      onclick={() => void credits.refetch()}
    >
      {m.project_create_retry()}
    </Button>
  </div>
{/if}
