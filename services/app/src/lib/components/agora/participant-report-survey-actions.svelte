<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";
  import Button from "$ui/shared/button.svelte";

  type Open = (options: { trigger: HTMLElement }) => Promise<void>;
  let {
    id,
    headingId,
    required,
    saved,
    review,
    begin,
  }: {
    id: string;
    headingId: string;
    required: boolean;
    saved: boolean;
    review: Open | undefined;
    begin: Open | undefined;
  } = $props();
</script>

{#snippet action(label: string, open: Open | undefined)}
  <Button
    variant="ghost"
    size="control"
    class="
      px-2
      hover:underline
    "
    aria-haspopup="dialog"
    onclick={(event: MouseEvent & { currentTarget: HTMLElement }) =>
      void open?.({ trigger: event.currentTarget })}>{label}</Button
  >
{/snippet}

<AnalysisReportSection {headingId} title={m.participant_survey_my_answers()}>
  <div
    {id}
    class="
      flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border
      border-sky-lighter bg-sky-lightest px-4 py-2 text-sm text-ink-dark
    "
  >
    <p class="min-w-0 grow basis-48">
      {required
        ? saved
          ? m.participant_survey_in_progress()
          : m.participant_survey_to_participate()
        : m.participant_survey_saved()}
    </p>
    {#if saved}{@render action(m.participant_survey_review(), review)}{/if}
    {#if required && begin}{@render action(
        saved
          ? m.participant_survey_manage_continue()
          : m.participant_survey_complete(),
        begin,
      )}{/if}
  </div>
</AnalysisReportSection>
