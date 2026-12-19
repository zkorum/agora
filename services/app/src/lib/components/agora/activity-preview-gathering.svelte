<script lang="ts">
  import type { Snippet } from "svelte";

  import type { GatheringParticipantResponse } from "#lib/api/gathering-analysis.js";
  import * as m from "#lib/paraglide/messages.js";

  import { gatheringResponseFormat } from "../../../../../shared/src/gathering.js";
  import type {
    ActivityPreviewInput,
    PreviewGatheringCollection,
  } from "./activity-preview-input.js";
  import type { AuthoringContent } from "./conversation-authoring.js";
  import GatheringParticipation from "./gathering-participation.svelte";
  import type { PreviewSurveyInput } from "./preview-report-input.js";
  import PreviewSurveyReport from "./preview-survey-report.svelte";

  let {
    participation,
    preModerationEnabled,
    format,
    collection,
    closed,
    allowParticipation,
    hasConfiguredSurvey,
    surveyActions,
    surveyReport,
  }: {
    participation: Extract<
      ActivityPreviewInput["activity"],
      { kind: "gathering" }
    >["participation"];
    preModerationEnabled: boolean;
    format: AuthoringContent["format"];
    collection: PreviewGatheringCollection;
    closed: boolean;
    allowParticipation: (
      trigger: HTMLElement | null,
      resume: () => void,
    ) => boolean;
    hasConfiguredSurvey: boolean;
    surveyActions: Snippet<[string]> | undefined;
    surveyReport?: PreviewSurveyInput;
  } = $props();

  // A new preview participant has no response in a linked source to amend.
  let saved = $state.raw<GatheringParticipantResponse>();
  const practiceCollection = $derived<PreviewGatheringCollection>(
    collection.visibility === "everyone" && saved && !preModerationEnabled
      ? { ...collection, responses: [...collection.responses, saved] }
      : collection,
  );
  const parsedFormat = $derived(gatheringResponseFormat.safeParse(format));
</script>

{#if parsedFormat.success}
  <GatheringParticipation
    approvalRequired={preModerationEnabled}
    format={parsedFormat.data}
    collection={practiceCollection}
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
