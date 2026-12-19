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
  import RichTextDisplay from "$ui/agora/rich-text-display.svelte";
  import Button from "$ui/shared/button.svelte";
  import ExpandableText from "$ui/shared/expandable-text.svelte";

  import { throwIfAborted } from "../../../../../shared/src/browser/abort.js";
  import ProjectAttributionSummary from "./project-attribution-summary.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import type { ProjectSettingsLink } from "./project-settings-target.js";

  let {
    projectSlugId,
    body,
    userId,
    openSettings,
    editField,
  }: {
    projectSlugId: string;
    body: string;
    userId: string;
    openSettings: (event: MouseEvent) => Promise<void>;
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
{#if client && credits.data !== null}
  <ProjectAttributionSummary
    {projectSlugId}
    {userId}
    {attributions}
    action={{ openSettings }}
  />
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
