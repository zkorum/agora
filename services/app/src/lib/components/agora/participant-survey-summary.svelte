<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import type { ParticipantSurveyScope } from "$state/agora/participant-surveys.svelte.js";
  import type {
    SurveyQuestionLabels,
    SurveyQuestionReading,
  } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";

  let {
    id,
    sections,
    reading,
    activityOpen,
    onedit,
    onwithdraw,
  }: {
    id: string;
    sections: {
      scope: ParticipantSurveyScope;
      canWithdraw?: boolean;
      questions: {
        id: string;
        prompt: string;
        required: boolean;
        stale?: boolean;
        needsConfirmation?: boolean;
        selectedOptions:
          { id: string; label: string; text: string | undefined }[] | undefined;
      }[];
    }[];
    reading?: SurveyQuestionReading;
    activityOpen: boolean;
    onedit?: (options: {
      scope: ParticipantSurveyScope;
      questionId: string;
      trigger: HTMLElement;
    }) => void;
    onwithdraw?: (options: {
      scope: ParticipantSurveyScope;
      trigger: HTMLElement;
    }) => void;
  } = $props();
  const list = $derived(new Intl.ListFormat(getLocale()));
</script>

<div class="@container/review grid min-w-0 gap-6">
  {#each sections as { scope, questions, canWithdraw } (scope)}
    <section aria-labelledby={`${id}-${scope}`} class="grid min-w-0 gap-3">
      <header class="grid gap-1">
        <h3 id={`${id}-${scope}`} tabindex="-1" class="text-base font-semibold">
          {scope === "project"
            ? m.participant_survey_project_questions()
            : m.participant_survey_activity_questions()}
        </h3>
        <p class="text-sm text-ink-light">
          {scope === "project"
            ? m.participant_survey_manage_project_help()
            : m.participant_survey_manage_activity_help()}
        </p>
      </header>
      <ul
        class="
          divide-y divide-sky-lighter rounded-xl border border-sky-lighter
        "
      >
        {#each questions as question (question.id)}
          {@const promptId = `${id}-${scope}-${question.id}`}
          <li class="grid min-w-0 gap-2 px-4 py-3">
            {#snippet answer(labels?: SurveyQuestionLabels, control?: Snippet)}
              <p id={promptId} dir="auto" class="font-medium wrap-anywhere">
                {labels?.prompt ?? question.prompt}
              </p>
              {@render control?.()}
              {#if activityOpen && onedit && question.needsConfirmation}
                <p role="status" class="text-sm text-ink-light">
                  {m.participant_survey_reconfirm()}
                </p>
              {/if}
              <div
                class="
                  grid min-w-0 items-center gap-x-3 gap-y-1
                  @min-[24rem]/review:grid-cols-[minmax(0,1fr)_auto]
                "
              >
                {#if question.stale}
                  <p class="text-sm text-ink-light"
                    >{m.participant_survey_stale()}</p
                  >
                {:else if question.selectedOptions?.some(({ text }) => text)}
                  <ul
                    class="
                      grid min-w-0 gap-2 text-sm wrap-anywhere text-ink-dark
                    "
                  >
                    {#each question.selectedOptions as option (option.id)}
                      <li>
                        <p dir="auto"
                          >{labels?.options.get(option.id) ?? option.label}</p
                        >
                        {#if option.text}
                          <p
                            dir="auto"
                            class="whitespace-pre-wrap text-ink-light"
                            >{option.text}</p
                          >
                        {/if}
                      </li>
                    {/each}
                  </ul>
                {:else if question.selectedOptions?.length}
                  <p dir="auto" class="text-sm wrap-anywhere text-ink-dark"
                    >{list.format(
                      question.selectedOptions.map(
                        ({ id, label }) => labels?.options.get(id) ?? label,
                      ),
                    )}</p
                  >
                {:else}
                  <p class="text-sm text-ink-light">
                    {question.selectedOptions
                      ? m.participant_survey_manage_skipped()
                      : question.required
                        ? m.participant_survey_manage_required_missing()
                        : m.participant_survey_manage_unanswered()}
                  </p>
                {/if}
                {#if activityOpen && onedit}
                  <Button
                    id={`${promptId}-edit`}
                    variant="ghost"
                    size="control"
                    class="justify-self-end"
                    aria-describedby={promptId}
                    onclick={(
                      event: MouseEvent & { currentTarget: HTMLElement },
                    ) => {
                      onedit({
                        scope,
                        questionId: question.id,
                        trigger: event.currentTarget,
                      });
                    }}
                  >
                    {question.needsConfirmation
                      ? m.participant_survey_review()
                      : question.selectedOptions !== undefined || question.stale
                        ? m.participant_survey_manage_edit_answer()
                        : m.participant_survey_manage_answer_question()}
                  </Button>
                {/if}
              </div>
            {/snippet}
            {#if reading}
              {@render reading(question.id, scope, answer)}
            {:else}
              {@render answer()}
            {/if}
          </li>
        {/each}
      </ul>
      {#if onwithdraw && (canWithdraw ?? questions.some((question) => question.stale === true || question.selectedOptions !== undefined))}
        <Button
          id={`${id}-${scope}-withdraw`}
          variant="quiet"
          size="control"
          class="
            justify-self-center text-red-darkest
            hover:bg-red-lightest
          "
          aria-describedby={`${id}-${scope}`}
          onclick={(event: MouseEvent & { currentTarget: HTMLElement }) => {
            onwithdraw({ scope, trigger: event.currentTarget });
          }}
          >{scope === "project"
            ? m.participant_survey_manage_withdraw_project()
            : m.participant_survey_manage_withdraw_activity()}</Button
        >
      {/if}
    </section>
  {/each}
</div>
