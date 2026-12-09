<script lang="ts">
  import type { Snippet } from "svelte";

  import type { CreatedProjectConversation } from "#lib/api/agora/conversation-setup.js";
  import type { GatheringParticipantResponse } from "#lib/api/gathering-analysis.js";
  import { snapshot } from "$app/navigation";
  import { page } from "$app/state";
  import type { createLocalParticipantGathering } from "$state/agora/local-participant-gathering.js";

  import GatheringParticipation from "./gathering-participation.svelte";
  import type {
    GatheringAnalysisSection,
    ParticipantActivityTab,
  } from "./view-types.js";

  let {
    conversation,
    tab = $bindable(),
    participantResponses,
    gathering,
    allowParticipation,
    onResponseSaved,
    surveyActions,
    hasConfiguredSurvey,
  }: {
    conversation: CreatedProjectConversation;
    tab: ParticipantActivityTab;
    participantResponses: readonly GatheringParticipantResponse[] | undefined;
    gathering: ReturnType<typeof createLocalParticipantGathering>;
    allowParticipation: (trigger?: HTMLElement | null) => boolean;
    onResponseSaved: () => void;
    surveyActions: Snippet<[string]> | undefined;
    hasConfiguredSurvey: boolean;
  } = $props();
  let section = $state<GatheringAnalysisSection>("responses");
  snapshot({
    id: "participant-gathering-report-section",
    capture: () => section,
    restore: (saved: typeof section) => (section = saved),
    reset: () => {
      if (!page.shallow) section = "responses";
    },
  });
  const setup = $derived(conversation.setup);
  const saved = $derived(gathering.savedResponse(conversation.id));
</script>

{#if setup.conversationType === "gathering"}
  <GatheringParticipation
    format={setup.responseFormat}
    bind:tab
    bind:section
    {allowParticipation}
    {hasConfiguredSurvey}
    {surveyActions}
    open={conversation.status === "open"}
    isAmendment={conversation.linkedConversation !== undefined}
    allowNewResponses={setup.allowNewResponses}
    {saved}
    copied={saved ? undefined : gathering.copiedResponse(conversation)}
    publicResponses={participantResponses !== undefined
      ? [
          ...setup.seedGatheringResponses.map((answers, i) => ({
            isSeed: true as const,
            responseSlugId: conversation.seedIds[i],
            answers,
          })),
          ...participantResponses,
        ]
      : undefined}
    destination={{
      projectSlug: conversation.projectSlug,
      conversationId: conversation.id,
    }}
    onsave={(answers: GatheringParticipantResponse["answers"]) => {
      gathering.save({ conversationId: conversation.id, answers });
      onResponseSaved();
    }}
  />
{/if}
