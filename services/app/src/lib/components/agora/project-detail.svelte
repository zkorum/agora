<script lang="ts">
  import { onDestroy, tick } from "svelte";

  import { participantProject } from "#lib/api/agora/participant-project.js";
  import {
    type CreateProjectConversationDraftInput,
    type ProjectConversationDraft,
    type ProjectConversationType,
    projectConversationTypeSchema,
  } from "#lib/api/agora/projects.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { navigating } from "$app/state";
  import {
    eligibleLinkedSources,
    lastPublishedConversationId,
    type LinkedConversationSource,
  } from "$logic/agora/linked-conversation.js";
  import { getProjectBodyDisplayHtml } from "$logic/agora/project-rich-text.js";
  import { displayLanguageCode } from "$logic/shared/display-language.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import { conversationKinds } from "$ui/agora/conversation-kinds.js";
  import { observePinnedHeight } from "$ui/agora/observe-pinned-height.js";
  import ProjectConversationCard from "$ui/agora/project-conversation-card.svelte";
  import Button from "$ui/shared/button.svelte";
  import EditableSummaryField from "$ui/shared/editable-summary-field.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import SelectionCard from "$ui/shared/selection-card.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import FacilitatorLinkedNext from "./facilitator-linked-next.svelte";
  import ProjectContactSummary from "./project-contact-summary.svelte";
  import ProjectConversationActions from "./project-conversation-actions.svelte";
  import {
    projectConversationCredit,
    projectConversationHref,
  } from "./project-conversation-navigation.js";
  import ProjectConversationOrderDialog from "./project-conversation-order-dialog.svelte";
  import ProjectConversationPicker from "./project-conversation-picker.svelte";
  import ProjectCreditsSummary from "./project-credits-summary.svelte";
  import { projectParticipationModeLabel } from "./project-presentation.js";
  import ProjectSurveyField from "./project-survey-field.svelte";
  import ProjectWorkspaceStatus from "./project-workspace-status.svelte";
  import { getWorkspaceTitleObserver } from "./workspace-page-header.js";

  let { projectSlug }: { projectSlug: string } = $props();
  const observeTitle = getWorkspaceTitleObserver();
  const { projects: workspace, openProjectSettings } = getWorkspaceProjects();
  const project = $derived(
    workspace.projects.find((entry) => entry.projectSlug === projectSlug),
  );
  const bodyHtml = $derived(
    project?.body ? getProjectBodyDisplayHtml(project.body) : "",
  );
  let beforeCreation = $state.raw<{
    projectSlug: string;
    conversations: readonly LinkedConversationSource[];
  }>();
  const conversations = $derived(
    beforeCreation?.projectSlug === projectSlug
      ? beforeCreation.conversations
      : workspace.getLinkedConversationSources(projectSlug),
  );
  const sourceById = $derived(
    new Map(conversations.map((source) => [source.id, source])),
  );
  const eligibleSourceIds = $derived(
    new Set(
      projectConversationTypeSchema.options.flatMap((targetType) =>
        eligibleLinkedSources({ sources: conversations, targetType }).map(
          ({ id }) => id,
        ),
      ),
    ),
  );
  const pickerSources = $derived(
    conversations.filter(({ id }) => eligibleSourceIds.has(id)),
  );
  const canDeleteActivity = $derived(
    workspace.canDelete({ projectSlug, kind: "conversation" }),
  );
  const lastPublishedId = $derived(lastPublishedConversationId(conversations));
  const projectTailId = $derived(conversations.at(-1)?.id);
  const activityCount = $derived(conversations.length);
  const contactOrganization = $derived.by(() => {
    const slug = project?.contact?.organizationSlug;
    if (!project || !slug) return undefined;
    return (
      project.ownerOrganizations.find((org) => org.organizationSlug === slug) ??
      project.referencedOrganizations.find(
        (org) => org.organizationSlug === slug,
      )
    );
  });
  const direction = $derived(getTextDirection());
  let pinActions = $state(false);
  let pickerOpen = $state(false);
  let pickerSourceId = $state<string>();
  let newActivityButton = $state.raw<
    HTMLButtonElement | HTMLAnchorElement | null
  >(null);
  let draftCreationFailed = $state(false);
  let duplicateFailedId = $state<string>();
  const creatingDraft = $derived(beforeCreation !== undefined);
  const draftCreationPending = $derived(
    creatingDraft || workspace.isCreatingConversationDraft,
  );
  let destroyed = false;

  onDestroy(() => {
    destroyed = true;
  });

  function reserveActionFooter(footer: HTMLElement) {
    const pane = footer.closest("main");
    // Both the scroll range and focus clearance belong to the shell's scroll pane.
    return observePinnedHeight((height) => {
      pinActions = height > 0;
      if (height)
        pane?.style.setProperty("--project-action-height", `${height}px`);
      else pane?.style.removeProperty("--project-action-height");
    })(footer);
  }

  function openPicker(event: MouseEvent): void {
    if (draftCreationPending) return;
    // Some browsers don't focus buttons on tap; give the dialog a return target.
    if (event.currentTarget instanceof HTMLButtonElement) {
      event.currentTarget.focus({ preventScroll: true });
    }
    openActivityPicker();
  }

  function openActivityPicker(sourceId?: string) {
    if (draftCreationPending) return;
    pickerSourceId = sourceId;
    draftCreationFailed = false;
    pickerOpen = true;
  }

  async function openNewDraft(
    write: (slug: string) => Promise<ProjectConversationDraft | undefined>,
  ): Promise<boolean> {
    if (draftCreationPending) return false;
    const slug = projectSlug;
    draftCreationFailed = false;
    duplicateFailedId = undefined;
    // Hold the current list in place while a saved draft opens, so the cards below don't move.
    beforeCreation = { projectSlug: slug, conversations };
    try {
      const draft = await write(slug);
      if (draft === undefined) return false;
      pickerOpen = false;
      await tick();
      // Keep the saved draft, but respect navigation away while the write was pending.
      if (!destroyed && projectSlug === slug && navigating.type === null) {
        try {
          await goto(projectConversationHref(draft));
        } catch {
          // The saved draft remains available in the activity list if navigation fails.
        }
      }
      return true;
    } catch {
      return false;
    } finally {
      beforeCreation = undefined;
    }
  }

  function createDraft(
    input: Omit<CreateProjectConversationDraftInput, "projectSlug">,
  ) {
    return openNewDraft((projectSlug) =>
      workspace.createConversationDraft({ projectSlug, ...input }),
    );
  }

  async function duplicateDraft(conversationId: string) {
    if (draftCreationPending) return;
    const slug = projectSlug;
    const created = await openNewDraft((projectSlug) =>
      workspace.duplicateConversationDraft({
        projectSlug,
        conversationId,
        displayLanguage: displayLanguageCode(getLocale()),
      }),
    );
    if (!created && !destroyed && projectSlug === slug)
      duplicateFailedId = conversationId;
  }

  async function createDraftFromCard(
    conversationType: ProjectConversationType,
  ): Promise<void> {
    if (draftCreationPending) return;
    const slug = projectSlug;
    const created = await createDraft({ conversationType });
    if (!created && !destroyed && projectSlug === slug) {
      draftCreationFailed = true;
    }
  }
</script>

<svelte:head>
  <title>{project?.projectTitle ?? m.app_nav_projects()} · Agora</title>
</svelte:head>

{#if workspace.status.kind === "idle" || workspace.status.kind === "loading"}
  <p class="sr-only" role="status">{m.project_create_loading()}</p>
  <div
    class="
      mx-auto grid max-w-[1008px] gap-6 px-[clamp(16px,3vw,24px)] pt-6 pb-12
    "
    aria-busy="true"
  >
    <Skeleton class="h-8 w-1/3" />
    <Skeleton class="h-16" />
    <Skeleton class="h-6 w-1/4" />
    <Skeleton class="h-44" />
    <Skeleton class="h-52" />
  </div>
{:else if workspace.status.kind !== "ready"}
  <div class="p-6"><ProjectWorkspaceStatus {workspace} /></div>
{:else if project}
  <div
    class="
      mx-auto grid max-w-[1008px] gap-6 px-[clamp(16px,3vw,24px)] pt-6 pb-12
    "
  >
    <header
      class="
        grid min-w-0 justify-items-start gap-1 border-b border-sky-lighter pb-4
      "
    >
      <EditableSummaryField
        variant="title"
        titleRegionAttachment={observeTitle({ title: project.projectTitle })}
        label={m.project_workspace_edit_name()}
        onedit={() => {
          openProjectSettings({ projectSlug, section: "name" });
        }}>{project.projectTitle}</EditableSummaryField
      >
      <EditableSummaryField
        variant={bodyHtml ? "description" : "add"}
        label={bodyHtml
          ? m.project_workspace_edit_description()
          : m.project_workspace_add_description()}
        onedit={() => {
          openProjectSettings({ projectSlug, section: "description" });
        }}
      >
        <!-- Only the sanitized and safely linkified display HTML belongs here. -->
        <div class="agora-rich-text">{@html bodyHtml}</div>
      </EditableSummaryField>
      <ProjectCreditsSummary
        credits={participantProject(project).credits}
        onedit={() => {
          openProjectSettings({ projectSlug, section: "public-credits" });
        }}
      />
    </header>

    <Panel labelledby="participation-heading" appearance="project">
      <h2
        class="
          border-b border-sky-lighter pb-3 text-lg font-semibold text-ink-darker
        "
        id="participation-heading"
      >
        {m.project_detail_participation()}
      </h2>
      <p class="mt-4 mb-5 text-ink-dark">
        {m.project_detail_participation_description()}
      </p>
      <div
        class="
          grid grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-4
        "
      >
        <Button
          variant="neutral"
          size="control"
          class="
            min-h-[54px] justify-start self-end text-start whitespace-normal
          "
          aria-haspopup="dialog"
          onclick={() => {
            openProjectSettings({ projectSlug, section: "access" });
          }}
        >
          <Icon name="shield" size={18} />
          <span class="flex-1"
            >{projectParticipationModeLabel(project.authentication)}</span
          >
          <Icon name="chevron" size={16} />
        </Button>
        <ProjectSurveyField {project} dir={direction} />
      </div>
    </Panel>

    {#if project.contact}
      <ProjectContactSummary
        contact={project.contact}
        organizationName={contactOrganization?.name}
      />
    {/if}

    <section
      class="
        min-w-0 rounded-2xl border border-sky-lighter bg-sky-white
        p-[clamp(16px,3vw,40px)]
      "
      aria-labelledby="activities-heading"
    >
      <!-- Reserve focus clearance below the sticky row even when its labels wrap. -->
      <div
        class="
          mb-4 flex flex-wrap items-center justify-between gap-3
          md:sticky md:top-0 md:z-10 md:-mt-3 md:mb-1 md:bg-sky-white md:py-3
          [&_h2]:text-lg [&_h2]:font-semibold
          md:[&~*_:is(a,button)]:scroll-mt-32
        "
      >
        <h2 id="activities-heading">
          {activityCount === 0
            ? m.project_create_conversations()
            : m.project_workspace_activity_count({
                count: formatAmount(activityCount),
              })}
        </h2>
        <div
          {@attach reserveActionFooter}
          class={[
            `
              flex max-w-full flex-wrap items-center justify-end gap-2
              max-md:border-t max-md:border-sky-lighter/75 max-md:pt-2
              max-md:pr-[max(15px,env(safe-area-inset-right,0px))]
              max-md:pb-(--workspace-action-bottom)
              max-md:pl-[max(15px,env(safe-area-inset-left,0px))]
            `,
            pinActions &&
              `
                max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-10
                max-md:bg-sky-white/75 max-md:backdrop-blur-sm
              `,
          ]}
          data-workspace-action-footer
        >
          {#if activityCount > 1}
            {#key projectSlug}
              <ProjectConversationOrderDialog
                {projectSlug}
                dir={direction}
                disabled={draftCreationPending}
              />
            {/key}
          {/if}
          <Button
            bind:ref={newActivityButton}
            variant="solid"
            size="control"
            class="max-w-full text-start"
            aria-haspopup="dialog"
            onclick={openPicker}
            disabled={draftCreationPending}
          >
            <Icon name="plus" size={18} /><span
              class="min-w-0 wrap-anywhere whitespace-normal"
              >{m.project_detail_new_conversation()}</span
            >
          </Button>
        </div>
      </div>
      {#if activityCount > 0}
        <ul class="mb-4 grid min-w-0 gap-4">
          {#each conversations as conversation (conversation.id)}
            {@const liveSource = conversation.linkedConversation
              ? sourceById.get(conversation.linkedConversation.sourceId)
              : undefined}
            <li>
              <ProjectConversationCard
                {conversation}
                dir={direction}
                duplicateFailed={duplicateFailedId === conversation.id}
                credit={projectConversationCredit({
                  projectSlug,
                  conversation,
                  liveSource,
                })}
                href={projectConversationHref({
                  projectSlug,
                  id: conversation.id,
                })}
              >
                {#snippet actions()}
                  <ProjectConversationActions
                    {project}
                    {conversation}
                    sources={conversations}
                    dir={direction}
                    pending={draftCreationPending}
                    onduplicate={() => void duplicateDraft(conversation.id)}
                    onlink={eligibleSourceIds.has(conversation.id)
                      ? () => {
                          openActivityPicker(conversation.id);
                        }
                      : undefined}
                    canDelete={canDeleteActivity}
                    ondeleted={() =>
                      newActivityButton?.focus({ preventScroll: true })}
                  />
                {/snippet}
                {#snippet next()}
                  {#if conversation.id === projectTailId || conversation.id === lastPublishedId}
                    <FacilitatorLinkedNext
                      {projectSlug}
                      anchorId={conversation.id}
                      context="project"
                      sources={conversations}
                    />
                  {/if}
                {/snippet}
              </ProjectConversationCard>
            </li>
          {/each}
        </ul>
      {/if}
      <div
        class="
          rounded-xl border border-dashed border-sky-light
          p-[clamp(16px,2vw,32px)]
          [&_h3]:mb-3.5 [&_h3]:text-sm [&_h3]:text-ink-light
        "
        aria-busy={creatingDraft && !pickerOpen}
      >
        <h3>
          {activityCount === 0
            ? m.project_detail_first_conversation()
            : m.project_detail_new_conversation()}
        </h3>
        <div
          class="
            grid grid-cols-[repeat(auto-fit,minmax(min(166px,100%),1fr))] gap-3
          "
        >
          {#each projectConversationTypeSchema.options as type (type)}
            <SelectionCard
              mode="action"
              onclick={() => {
                void createDraftFromCard(type);
              }}
              disabled={draftCreationPending}
            >
              {#snippet heading()}<ConversationBadge kind={type} />{/snippet}
              {conversationKinds[type].shortDescription()}
            </SelectionCard>
          {/each}
        </div>
        {#if draftCreationFailed}
          <p class="mt-3 text-sm text-red-darkest" role="alert">
            {m.project_workspace_activity_create_error()}
          </p>
        {/if}
      </div>
    </section>
  </div>
  {#if pickerOpen}
    <ProjectConversationPicker
      bind:open={pickerOpen}
      {direction}
      initialSourceId={pickerSourceId}
      sources={pickerSources}
      pending={draftCreationPending}
      oncreate={createDraft}
    />
  {/if}
{:else}
  <p class="p-6" role="status">{m.project_create_not_found()}</p>
{/if}
