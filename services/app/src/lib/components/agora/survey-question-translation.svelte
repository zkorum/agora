<script lang="ts">
  import type { Snippet } from "svelte";

  import type { PostApiV1ConversationParticipantOnboardingSurveyReadResponse } from "#lib/api/generated/types.gen.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import type { SurveyQuestionLabels } from "$ui/agora/view-types.js";

  import ContributionTranslation from "./contribution-translation.svelte";
  import TranslationControl from "./translation-control.svelte";
  import { getTranslationRequests } from "./translation-requests.svelte.js";

  type Question = Extract<
    PostApiV1ConversationParticipantOnboardingSurveyReadResponse,
    { success: true }
  >["questions"][number];
  type Content = Extract<
    Question["displayContent"],
    { status: "available" }
  >["content"];
  let {
    conversationSlugId,
    locale,
    scope,
    questionSlugId,
    sourceContent,
    displayContent,
    children,
  }: {
    conversationSlugId: string;
    locale: Locale;
    scope: "project" | "activity";
    questionSlugId: string;
    sourceContent: Content;
    displayContent: Question["displayContent"];
    children: Snippet<[labels: SurveyQuestionLabels, control?: Snippet]>;
  } = $props();

  // A live form also contains the participant's answers. Only the original
  // wording and option IDs belong in a translation reading.
  const surveySource = $derived({
    questionText: sourceContent.questionText,
    options: sourceContent.options.map(({ optionSlugId, optionText }) => ({
      optionSlugId,
      optionText,
    })),
  });
  function labels(content: Content): SurveyQuestionLabels {
    return {
      prompt: content.questionText,
      options: new Map(
        content.options.map(({ optionSlugId, optionText }) => [
          optionSlugId,
          optionText,
        ]),
      ),
    };
  }

  // Machine-translated project questions arrive with both variants. Manual
  // wording is already an original and has no alternate.
  const requests = getTranslationRequests();
  const projectRevision = $derived(
    scope === "project" &&
      displayContent.status === "available" &&
      displayContent.mode === "translated" &&
      displayContent.translationControl === null
      ? JSON.stringify([
          conversationSlugId,
          questionSlugId,
          locale,
          displayContent.sourceVersion,
          surveySource,
        ])
      : undefined,
  );
  let project = $derived({
    owner: requests.owner,
    revision: projectRevision,
    original: false,
  });
</script>

{#snippet localControl()}
  <TranslationControl
    translated={!project.original}
    ontoggle={() => {
      project = { ...project, original: !project.original };
    }}
  />
{/snippet}

{#if displayContent.status !== "available"}
  {@render children(labels(surveySource))}
{:else if scope === "project"}
  {@render children(
    labels(project.original ? surveySource : displayContent.content),
    project.revision ? localControl : undefined,
  )}
{:else}
  <ContributionTranslation
    {locale}
    {displayContent}
    {surveySource}
    subject={{
      kind: "survey_question",
      conversationSlugId,
      questionSlugId,
      sourceVersion: displayContent.sourceVersion,
    }}
  >
    {#snippet question(content: Content, control: Snippet)}
      {@render children(labels(content), control)}
    {/snippet}
  </ContributionTranslation>
{/if}
