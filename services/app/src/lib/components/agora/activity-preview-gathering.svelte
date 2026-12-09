<script lang="ts">
  import type { Snippet } from "svelte";

  import type {
    GatheringAnalysisResponse,
    GatheringParticipantResponse,
  } from "#lib/api/gathering-analysis.js";
  import * as m from "#lib/paraglide/messages.js";

  import { gatheringResponseFormat } from "../../../../../shared/src/gathering.js";
  import type { AuthoringContent } from "./conversation-authoring.js";
  import type { ParticipationSettings } from "./conversation-settings.js";
  import GatheringParticipation from "./gathering-participation.svelte";

  let {
    participation,
    format,
    publicResponses,
    closed,
    allowParticipation,
    hasConfiguredSurvey,
    surveyActions,
  }: {
    participation: Extract<ParticipationSettings, { kind: "gathering" }>;
    format: AuthoringContent["format"];
    publicResponses: readonly GatheringAnalysisResponse[] | undefined;
    closed: boolean;
    allowParticipation: (trigger?: HTMLElement | null) => boolean;
    hasConfiguredSurvey: boolean;
    surveyActions: Snippet<[string]> | undefined;
  } = $props();

  // A new preview participant has no response in a linked source to amend.
  let saved = $state.raw<GatheringParticipantResponse>();
  const parsedFormat = $derived(gatheringResponseFormat.safeParse(format));
</script>

{#if parsedFormat.success}
  <GatheringParticipation
    format={parsedFormat.data}
    {publicResponses}
    {saved}
    {hasConfiguredSurvey}
    {surveyActions}
    {allowParticipation}
    isAmendment={participation.gatheringMode === "amend"}
    open={!closed}
    allowNewResponses={participation.allowNewResponses}
    onsave={(answers: GatheringParticipantResponse["answers"]) =>
      (saved = {
        responseSlugId: saved?.responseSlugId ?? crypto.randomUUID(),
        savedAt: new Date().toISOString(),
        isSeed: false,
        answers,
      })}
  />
{:else}
  <p>{m.authoring_check_content()}</p>
{/if}
