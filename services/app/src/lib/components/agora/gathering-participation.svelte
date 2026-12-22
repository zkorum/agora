<script lang="ts">
  import { onDestroy, type Snippet, tick } from "svelte";

  import type { GatheringParticipantResponse } from "#lib/api/gathering-analysis.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import {
    gatheringAnswerLimits,
    type GatheringResponseFormat,
    getGatheringResponseFields,
  } from "$logic/agora/gathering-format.js";
  import {
    formatCharacterCount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import ExpandableGatheringAnswers from "$ui/agora/expandable-gathering-answers.svelte";
  import ParticipationSubmitFooter from "$ui/agora/participation-submit-footer.svelte";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import Tabs from "$ui/shared/tabs.svelte";
  import { dismissToast, showSuccessToast } from "$ui/shared/toast.js";

  import { createGatheringAnswerParser } from "../../../../../shared/src/gathering.js";
  import { MAX_GATHERING_TEXT_LENGTH } from "../../../../../shared/src/gatheringLimits.js";
  import {
    countUnicodeCodePoints,
    isPostgresText,
  } from "../../../../../shared/src/shared.js";
  import {
    gatheringPreviewMessage,
    type PreviewGatheringCollection,
  } from "./activity-preview-input.js";
  import GatheringAnalysisReport from "./gathering-analysis-report.svelte";
  import ParticipantActionBar from "./participant-action-bar.svelte";
  import type {
    GatheringAnalysisSection,
    ParticipantActivityTab,
  } from "./view-types.js";

  let {
    format,
    approvalRequired = false,
    saved,
    collection,
    analysisFeedback,
    onanalysis,
    allowNewResponses,
    isAmendment,
    open,
    tab = $bindable("participate"),
    section = $bindable("responses"),
    allowParticipation,
    onsave,
    surveyActions,
    surveyResults,
    hasConfiguredSurvey,
  }: {
    format: GatheringResponseFormat;
    approvalRequired?: boolean;
    saved: GatheringParticipantResponse | undefined;
    collection: PreviewGatheringCollection;
    analysisFeedback?: Snippet;
    onanalysis?: () => void;
    allowNewResponses: boolean;
    isAmendment: boolean;
    open: boolean;
    tab?: ParticipantActivityTab;
    section?: GatheringAnalysisSection;
    allowParticipation: (
      trigger: HTMLElement | null,
      resume: () => void,
    ) => boolean;
    onsave: (answers: GatheringParticipantResponse["answers"]) => void;
    surveyActions?: Snippet<[string]>;
    surveyResults?: Snippet<[string]>;
    hasConfiguredSurvey: boolean;
  } = $props();

  const canWrite = $derived(open && (saved !== undefined || allowNewResponses));
  const counts = $derived.by(() => {
    if (analysisFeedback || collection.visibility !== "everyone")
      return undefined;
    const { responses } = collection;
    return {
      kind: "gathering" as const,
      responseCount: responses.length,
      participantCount: responses.length,
    };
  });
  const tabs = $derived([
    {
      value: "participate",
      icon: "gathering",
      compactLabel: true,
      label: m.authoring_response_preview(),
    },
    {
      value: "analysis",
      label: m.draft_preview_analysis(),
      icon: "results",
    },
  ] as const);
  let editing = $state(false);
  const showingSaved = $derived(saved !== undefined && !editing);
  const baseline = $derived<Record<string, string>>(
    Object.fromEntries(
      saved?.answers.map(({ fieldId, value }) => [fieldId, value]) ?? [],
    ),
  );
  let values = $derived(baseline);
  const parser = $derived(createGatheringAnswerParser(format));
  const fields = $derived(
    format.map((field) => {
      const value = values[field.fieldId] ?? "";
      const count = countUnicodeCodePoints(value);
      const error = !isPostgresText(value)
        ? m.survey_text_invalid()
        : count > field.characterLimit
          ? m.survey_text_too_long({
              limit: formatExactAmount(field.characterLimit),
            })
          : field.required && value.length > 0 && !value.trim()
            ? m.gathering_format_required()
            : undefined;
      return { ...field, value, count, error };
    }),
  );
  const totalCount = $derived(
    fields.reduce((total, field) => total + field.count, 0),
  );
  const showResponseBudget = $derived(
    format.reduce((sum, field) => sum + field.characterLimit, 0) >
      MAX_GATHERING_TEXT_LENGTH,
  );
  const parsed = $derived.by(() => {
    if (
      fields.some(
        (field) =>
          field.error !== undefined || (field.required && !field.value),
      ) ||
      totalCount > MAX_GATHERING_TEXT_LENGTH
    )
      return undefined;
    const answers = fields.map(({ fieldId, value }) => ({
      fieldId,
      value,
    }));
    if (!answers.some(({ value }) => value.trim())) return undefined;
    try {
      return parser(answers);
    } catch {
      return undefined;
    }
  });
  const changed = $derived(
    parsed?.some(({ fieldId, value }) => value !== (baseline[fieldId] ?? "")),
  );
  const submission = $derived(
    canWrite && !showingSaved && changed ? parsed : undefined,
  );
  const formId = $props.id();
  const toastId = `${formId}-submitted`;
  onDestroy(() => {
    dismissToast(toastId);
  });
  const editId = `${formId}-edit`;
  let tabsRef = $state.raw<HTMLElement | null>(null);
  let pinnedHeight = $state(0);
  let footerHeight = $state(0);

  function changeTab(next: ParticipantActivityTab) {
    if (next === "analysis" && tab !== next) onanalysis?.();
    tab = next;
  }
  async function focusTab(next: ParticipantActivityTab) {
    changeTab(next);
    await tick();
    tabsRef
      ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
      ?.focus();
  }

  function browse() {
    section = "responses";
    return focusTab("analysis");
  }

  async function edit() {
    editing = true;
    await tick();
    document
      .getElementById(formId)
      ?.querySelector<HTMLElement>("input, textarea")
      ?.focus();
  }

  async function cancelEdit() {
    values = baseline;
    editing = false;
    await tick();
    document.getElementById(editId)?.focus();
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    const answers = submission;
    if (!answers) return;
    const save = () => void saveResponse(answers);
    if (allowParticipation(event.submitter, save)) save();
  }

  async function saveResponse(
    answers: GatheringParticipantResponse["answers"],
  ) {
    if (submission !== answers) return;
    onsave(answers);
    editing = false;
    showSuccessToast({
      id: toastId,
      message: approvalRequired
        ? m.participant_gather_review()
        : m.participant_gather_submitted(),
    });
    await tick();
    document.getElementById(editId)?.focus();
  }
</script>

{#snippet ownAnswers(response: GatheringParticipantResponse)}
  {#if approvalRequired}<p class="mb-2 text-sm text-ink-light"
      >{m.submission_pending()}</p
    >{/if}
  <ExpandableGatheringAnswers
    fields={getGatheringResponseFields({
      responseFormat: format,
      answers: response.answers,
    })}
  />
{/snippet}

{#snippet me()}
  {#if saved}
    {@render ownAnswers(saved)}
  {:else}
    <p>{m.participant_gather_no_response()}</p>
    <Button
      size="control"
      variant="neutral"
      onclick={() => focusTab("participate")}
    >
      {m.authoring_response_preview()}
    </Button>
  {/if}
{/snippet}

<Tabs
  bind:tabsRef
  appearance="conversation"
  value={tab}
  {tabs}
  label={m.project_detail_gathering()}
  rootProps={{ dir: getTextDirection() }}
  onValueChange={changeTab}
>
  {#snippet layout(list: Snippet, panels: Snippet)}
    <ParticipantActionBar {list} {counts} bind:pinnedHeight />
    {@render panels()}
  {/snippet}
  {#snippet panel(active)}
    <div
      style:--analysis-sticky-top={`${pinnedHeight}px`}
      class="
        grid min-w-0 gap-4
        [&_:is(input,textarea,button)]:scroll-mt-[calc(var(--analysis-sticky-top)+0.5rem)]
      "
    >
      {#if active === "analysis" && analysisFeedback}
        {@render analysisFeedback()}
      {:else if active === "analysis"}
        <GatheringAnalysisReport
          {collection}
          {me}
          {surveyActions}
          responseFormat={format}
          {surveyResults}
          {hasConfiguredSurvey}
          bind:section
          emptyDescription={m.gathering_moderation_no_participant_responses()}
        />
      {:else if saved && (showingSaved || !open)}
        <Panel>
          {@render ownAnswers(saved)}
          <div class="mt-6 flex flex-wrap gap-3">
            {#if canWrite}
              <Button
                id={editId}
                variant="neutral"
                size="control"
                onclick={edit}>{m.authoring_edit_response()}</Button
              >
            {/if}
            <Button variant="neutral" size="control" onclick={browse}
              >{m.authoring_responses()}</Button
            >
          </div>
        </Panel>
      {:else if !canWrite}
        <Panel
          title={isAmendment && !saved && open
            ? m.participant_gather_no_own()
            : undefined}
        >
          <p
            >{!open
              ? m.moderation_submissions_closed()
              : isAmendment
                ? m.participant_gather_no_own_help()
                : m.gathering_moderation_submissions_off()}</p
          >
          <Button class="mt-5" variant="neutral" size="control" onclick={browse}
            >{m.authoring_responses()}</Button
          >
        </Panel>
      {:else}
        <Panel
          title={saved ? m.participant_gather_amend() : undefined}
          description={gatheringPreviewMessage(collection)}
        >
          <form
            id={formId}
            autocomplete="off"
            class="
              @container [--participation-footer-gutter:--spacing(4)]
              md:[--participation-footer-gutter:var(--panel-padding,28px)]
            "
            onsubmit={submit}
          >
            <div
              class="
                grid grid-cols-1 gap-5 wrap-anywhere
                [&_:is(input,textarea)]:scroll-mb-1.5
                @min-[15rem]:[&_:is(input,textarea)]:scroll-mb-[calc(var(--footer-height)+6px)]
              "
              style:--footer-height={`${footerHeight}px`}
            >
              {#each fields as field (field.fieldId)}
                {@const props = {
                  required: field.required,
                  "aria-describedby": showResponseBudget
                    ? `${formId}-budget`
                    : undefined,
                }}
                <Field
                  label={field.label}
                  multiline={field.characterLimit >
                    gatheringAnswerLimits.short ||
                    /[\r\n]/u.test(baseline[field.fieldId] ?? "")}
                  inputProps={props}
                  textareaProps={props}
                  bind:value={
                    () => values[field.fieldId] ?? "",
                    (value: string) =>
                      (values = {
                        ...values,
                        [field.fieldId]: value,
                      })
                  }
                  error={field.error}
                  hint={formatCharacterCount({
                    count: field.count,
                    limit: field.characterLimit,
                  })}
                />
              {/each}
              {#if showResponseBudget}
                <p
                  class="text-end text-sm text-ink-light"
                  id={`${formId}-budget`}
                >
                  {m.authoring_response_preview()}:
                  {totalCount > MAX_GATHERING_TEXT_LENGTH
                    ? m.survey_text_too_long({
                        limit: formatExactAmount(MAX_GATHERING_TEXT_LENGTH),
                      })
                    : formatCharacterCount({
                        count: totalCount,
                        limit: MAX_GATHERING_TEXT_LENGTH,
                      })}
                </p>
              {/if}
            </div>
            {#if approvalRequired}<p class="mt-3 text-sm text-ink-light"
                >{m.submission_hint()}</p
              >{/if}
            <ParticipationSubmitFooter
              bind:pinnedHeight={footerHeight}
              action={{
                kind: "submit",
                label: approvalRequired
                  ? m.submission_send()
                  : saved
                    ? m.conversation_settings_save()
                    : m.participant_gather_submit(),
                disabled: !submission,
              }}
              secondary={editing ? cancelButton : undefined}
            />
            {#snippet cancelButton()}
              <Button
                type="button"
                variant="quiet"
                size="control"
                onclick={cancelEdit}>{m.project_create_cancel()}</Button
              >
            {/snippet}
          </form>
        </Panel>
      {/if}
    </div>
  {/snippet}
</Tabs>
