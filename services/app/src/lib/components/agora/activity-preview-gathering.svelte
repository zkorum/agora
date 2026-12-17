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
  import type { PreviewSurveyInput } from "./preview-report-input.js";
  import PreviewSurveyReport from "./preview-survey-report.svelte";

  let {
    participation,
    preModerationEnabled,
    format,
    publicResponses,
    collectionRestriction,
    closed,
    allowParticipation,
    hasConfiguredSurvey,
    surveyActions,
    surveyReport,
  }: {
    participation: Extract<ParticipationSettings, { kind: "gathering" }>;
    preModerationEnabled: boolean;
    format: AuthoringContent["format"];
    publicResponses: readonly GatheringAnalysisResponse[] | undefined;
    collectionRestriction?: "while_closed";
    closed: boolean;
    allowParticipation: (trigger?: HTMLElement | null) => boolean;
    hasConfiguredSurvey: boolean;
    surveyActions: Snippet<[string]> | undefined;
    surveyReport?: PreviewSurveyInput;
  } = $props();

  // A new preview participant has no response in a linked source to amend.
  let saved = $state.raw<GatheringParticipantResponse>();
  const parsedFormat = $derived(gatheringResponseFormat.safeParse(format));
</script>

{#if parsedFormat.success}
  <GatheringParticipation
    approvalRequired={preModerationEnabled}
    format={parsedFormat.data}
    {publicResponses}
    {collectionRestriction}
    {saved}
    hasConfiguredSurvey={hasConfiguredSurvey ||
      (surveyReport?.kind === "report" && surveyReport.hasSurvey)}
    surveyResults={surveyReport ? report : undefined}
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

{#snippet report(headingId: string)}
  {#if surveyReport}<PreviewSurveyReport
      {headingId}
      result={surveyReport}
    />{/if}
{/snippet}
