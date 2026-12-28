<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { draftActivityKey } from "$logic/agora/linked-conversation.js";
  import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import LinkedConversationCredit from "$ui/agora/linked-conversation-credit.svelte";
  import RichTextDisplay from "$ui/agora/rich-text-display.svelte";
  import type { ConversationViewStatus } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import Chip from "$ui/shared/chip.svelte";
  import type { ConversationViewKind } from "$ui/shared/conversation-kinds.js";
  import ExpandableText from "$ui/shared/expandable-text.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import RefreshButton from "$ui/shared/refresh-button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import CreateActivityDraft from "./create-activity-draft.svelte";
  import { createLinkedConversationCatalog } from "./linked-conversation-catalog.svelte.js";
  import { projectConversationCredit } from "./project-conversation-navigation.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    projectSlugId,
    anchorId: anchorSlugId,
    title,
    description,
    kind,
    method,
    status,
    settingsHref,
    onrefresh,
    oneditname,
    oneditdescription,
    disabled = false,
  }: {
    projectSlugId: string;
    anchorId: string;
    title: string;
    description?: string | null;
    kind?: ConversationViewKind;
    method?: PrioritizationMethod;
    status: ConversationViewStatus;
    settingsHref?: string;
    onrefresh?: () => Promise<void>;
    oneditname?: (event: MouseEvent) => void;
    oneditdescription?: (event: MouseEvent) => void;
    disabled?: boolean;
  } = $props();
  const visit = getActivityPreviewVisit();
  const session = getProjectManagementSession();
  const query = createLinkedConversationCatalog(() => projectSlugId);
  const catalog = $derived(query.sources);
  const anchorId = $derived(
    status === "draft" ? draftActivityKey(anchorSlugId) : anchorSlugId,
  );
  const credit = $derived.by(() => {
    const conversation = catalog?.find((row) => row.id === anchorId);
    if (!conversation?.linkedConversation) return;
    const sourceId = conversation.linkedConversation.sourceId;
    const liveSource = catalog?.find((row) => row.id === sourceId);
    return projectConversationCredit({ conversation, liveSource });
  });
</script>

{#snippet editAction(
  label: string,
  onedit: ((event: MouseEvent) => void) | undefined,
  add = false,
)}
  {#if onedit ?? settingsHref}
    <Button
      variant="unstyled"
      {...onedit
        ? {
            onclick: (event: MouseEvent) => {
              if (event.currentTarget instanceof HTMLElement)
                event.currentTarget.focus({ preventScroll: true });
              onedit(event);
            },
          }
        : { href: settingsHref }}
      disabled={disabled ||
        visit.publishedBusy ||
        visit.source?.settingsDisabled?.()}
      class={[
        `
          cursor-pointer rounded-lg text-ink-light
          focus-visible:outline-2 focus-visible:outline-offset-2
          focus-visible:outline-primary-base
          disabled:cursor-not-allowed
        `,
        add
          ? `
            inline-flex min-h-10 items-center gap-2 justify-self-start px-2
            text-start text-sm
            hover:bg-sky-lightest
          `
          : `
            absolute inset-0 flex items-start justify-end p-2
            hover:text-primary-dark
          `,
      ]}
      aria-label={label}
      aria-haspopup="dialog"
    >
      {#if add}
        <span class="icon-[lucide--plus] size-4 shrink-0" aria-hidden="true"
        ></span>
        {label}
      {:else}
        <span class="icon-[lucide--pencil] size-4 shrink-0" aria-hidden="true"
        ></span>
      {/if}
    </Button>
  {/if}
{/snippet}

<Panel appearance="activity">
  <div class="grid min-w-0 grid-cols-1 gap-4">
    <div class="flex min-w-0 flex-wrap items-center gap-2">
      {#if kind}
        <ConversationBadge {kind} {method} variant="guidance" />
      {/if}
      <div class="ms-auto flex flex-wrap items-center justify-end gap-2">
        {#if onrefresh}
          <RefreshButton
            {onrefresh}
            disabled={visit.publishedBusy || visit.dirty}
          />
        {/if}
        <ConversationBadge {status} />
        {#if visit.dirty}
          <Chip variant="tinted">
            <span
              class="icon-[lucide--pencil] size-3 shrink-0"
              aria-hidden="true"
            ></span>
            {m.conversation_edit_unpublished()}
          </Chip>
        {/if}
      </div>
    </div>
    <div class="grid min-w-0 justify-items-start gap-1">
      <div
        class={[
          "relative max-w-full min-w-0 rounded-lg",
          (settingsHref ?? oneditname) &&
            `
              min-h-10 py-1 pe-10
              hover:bg-sky-lightest
            `,
        ]}
      >
        <WorkspacePageHeading {title} />
        {@render editAction(m.conversation_settings_edit_name(), oneditname)}
      </div>
      {#if credit}
        <LinkedConversationCredit
          {credit}
          targetTitle={title}
          compact
          dir={getTextDirection()}
        />
      {/if}
    </div>
    {#if description}
      <div
        class={[
          `
            relative isolate min-w-0 rounded-xl bg-sky-lightest px-4 py-3
            [&_a[target]]:relative [&_a[target]]:z-1
          `,
          (settingsHref ?? oneditdescription) && "pe-10",
        ]}
      >
        <ExpandableText lines={3}>
          <RichTextDisplay html={description} />
        </ExpandableText>
        {@render editAction(
          m.conversation_settings_edit_description(),
          oneditdescription,
        )}
      </div>
    {:else}
      {@render editAction(
        m.conversation_settings_add_description(),
        oneditdescription,
        true,
      )}
    {/if}
    {#if catalog && session.userId}
      {#key `${session.userId}:${projectSlugId}:${anchorId}`}
        <CreateActivityDraft
          userId={session.userId}
          {projectSlugId}
          {anchorId}
          {catalog}
          {disabled}
          context="activity"
        />
      {/key}
    {:else if query.isPending}
      <Skeleton class="h-8 w-full rounded-lg" />
    {/if}
    {#if query.isError}
      <ReadRetry
        message={`${m.linked_picker_title()}: ${m.authoring_action_failed()}`}
        loading={query.isFetching}
        retry={query.refetch}
      />
    {/if}
  </div>
</Panel>
