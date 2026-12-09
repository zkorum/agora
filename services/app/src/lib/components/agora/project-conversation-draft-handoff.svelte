<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import {
    linkedContributionReviews,
    selectedLinkedContributions,
  } from "$logic/agora/linked-conversation.js";
  import { rankingSourceChoices } from "$logic/agora/plural-voting.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import Panel from "$ui/shared/panel.svelte";

  import ConversationExportAction from "./conversation-export-action.svelte";
  import { getConversationSettings } from "./conversation-settings.js";
  import FacilitatorLinkedNext from "./facilitator-linked-next.svelte";
  import ProjectConversationDraftPreview from "./project-conversation-draft-preview.svelte";
  import {
    projectConversationCredit,
    projectConversationHref,
  } from "./project-conversation-navigation.js";
  import ProjectWorkspaceStatus from "./project-workspace-status.svelte";
  import {
    facilitatorQuestionHref,
    pinnedQuestion,
    type ResolveRankingSource,
  } from "./ranking-source-navigation.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let { projectSlug, draftId }: { projectSlug: string; draftId: string } =
    $props();
  const { projects: workspace } = getWorkspaceProjects();
  const session = getConversationSettings();
  const prioritizationAnalysis = $derived.by(() => {
    const participation = session.applied?.participation;
    if (
      session.tab !== "analysis" ||
      workspace.status.kind !== "ready" ||
      participation?.kind !== "prioritizing" ||
      !participation.method ||
      !session.content
    )
      return undefined;
    const link = draft && session.applied?.linkedConversation;
    const source =
      link && session.linkedSources.find(({ id }) => id === link.sourceId);
    const items = source
      ? linkedContributionReviews({
          selected: selectedLinkedContributions({
            source,
            link,
            targetType: "prioritizing",
          }),
          targetType: "prioritizing",
          previous: link,
        })
          .flatMap(({ id, content, accepted }) =>
            accepted ? [{ id: `linked:${id}`, content }] : [],
          )
          .concat(session.content.statements)
      : session.content.statements;
    if (
      participation.method !== "qv" &&
      session.applied?.linkedConversation &&
      !items.length
    )
      return undefined;
    return workspace.status.api.previewPrioritizationAnalysis?.({
      items,
      audience: "facilitator",
      conversation: created,
      ...(participation.method === "qv"
        ? {
            method: participation.method,
            allowOpposition: participation.allowOpposition,
            rankingConfig: participation.rankingConfig,
            rankingSources: rankingSourceChoices({
              projectSurvey: project?.survey,
              activitySurvey: session.applied?.settings?.activitySurvey,
              projectSources: session.projectSources,
              linkedSourceId: (
                created?.linkedConversation ??
                session.applied?.linkedConversation
              )?.sourceId,
            }),
          }
        : { method: participation.method }),
    });
  });
  const project = $derived(
    workspace.projects.find((p) => p.projectSlug === projectSlug),
  );
  const draft = $derived(
    workspace
      .getConversationDrafts(projectSlug)
      .find((item) => item.id === draftId),
  );
  const created = $derived(
    workspace.getCreatedConversation({ projectSlug, conversationId: draftId }),
  );
  const publishedCredit = $derived(
    created?.linkedConversation
      ? projectConversationCredit({
          projectSlug,
          conversation: created,
          liveSource: session.projectSources.find(
            ({ id }) => id === created.linkedConversation?.sourceId,
          ),
        })
      : undefined,
  );
  const resolveSource: ResolveRankingSource = (source) => {
    if (!project || !created || !workspace.hasMockControls) return undefined;
    const origin =
      "conversationId" in source
        ? workspace.getCreatedConversation({
            projectSlug,
            conversationId: source.conversationId,
          })
        : created;
    if (
      !origin ||
      ("conversationId" in source && origin.setup.conversationType !== "polis")
    )
      return undefined;
    if (source.kind === "mapping") {
      if (!workspace.getPolisAnalysis(origin.id)) return undefined;
      return {
        kind: "link",
        href: `${projectConversationHref({ projectSlug, id: origin.id })}?tab=analysis`,
      };
    }
    if (
      source.kind === "linkedMappingSurvey" &&
      origin.id !== created.linkedConversation?.sourceId
    )
      return undefined;
    if (
      !pinnedQuestion({
        survey:
          source.kind === "projectSurvey"
            ? project.survey
            : origin.settings?.activitySurvey,
        pin: source,
      })
    )
      return undefined;
    return {
      kind: "link",
      href: facilitatorQuestionHref({
        projectSlug,
        conversationId: created.id,
        source,
      }),
    };
  };
  const title = $derived(
    (draft ?? created) && project
      ? (session.applied?.title ?? m.project_workspace_activity_untitled())
      : workspace.status.kind === "ready"
        ? m.project_draft_not_found()
        : m.project_workspace_details(),
  );
</script>

<svelte:head>
  <title>{title} · Agora</title>
</svelte:head>

{#if workspace.status.kind === "ready" && (draft ?? created) && project && session.applied && session.content}
  {#key draftId}
    <ProjectConversationDraftPreview
      {resolveSource}
      projectSurvey={project.survey}
      section={session.tab}
      polisAnalysis={created?.setup.conversationType === "polis"
        ? workspace.getPolisAnalysis(created.id)
        : undefined}
      {prioritizationAnalysis}
      gatheringParticipantResponses={created?.setup.conversationType ===
      "gathering"
        ? workspace.getGatheringParticipantResponses(created.id)
        : []}
      dirty={session.dirty}
      mappingGenerationStatus={session.mappingGenerationStatus}
      getSampleOpinionReview={session.getSampleOpinionReview}
      settings={session.applied}
      linkedSources={session.linkedSources}
      projectSources={session.projectSources}
      {publishedCredit}
      onlinkedconversation={session.setLinkedConversation}
      onparticipation={session.setParticipation}
      onedit={session.edit}
      content={session.content}
      pending={workspace.isUpdatingCreatedConversation ||
        workspace.isSavingConversationDraftSettings ||
        workspace.isPublishingConversationDraft}
      status={created?.status ?? "draft"}
      onchange={session.replaceContent}
    >
      {#snippet exportAction()}
        {#if created}
          <ConversationExportAction conversation={created} source="workspace" />
        {/if}
      {/snippet}
      {#snippet nextActivity()}
        <FacilitatorLinkedNext
          {projectSlug}
          anchorId={draftId}
          context="activity"
          sources={session.projectSources}
        />
      {/snippet}
    </ProjectConversationDraftPreview>
  {/key}
{:else}
  <section class="mx-auto max-w-[760px] p-[clamp(16px,4vw,48px)]">
    <Panel>
      <div
        class="
          grid justify-items-start gap-3 p-[clamp(16px,4vw,32px)] text-ink-light
        "
      >
        {#if workspace.status.kind !== "ready"}
          <ProjectWorkspaceStatus {workspace} />
        {:else}
          <WorkspacePageHeading {title} size="large" />
        {/if}
      </div>
    </Panel>
  </section>
{/if}
