<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import type { PolisOutcome } from "$logic/agora/polis-analysis.js";
  import HelpDialog from "$ui/shared/help-dialog.svelte";

  let { section }: { section: PolisOutcome | "groups" | "me" | "survey" } =
    $props();
  const topics = {
    approved: {
      title: m.polis_analysis_approved,
      explanation: m.polis_analysis_approved_detail,
      note: m.polis_analysis_significance,
    },
    rejected: {
      title: m.polis_analysis_rejected,
      explanation: m.polis_analysis_rejected_detail,
      note: m.polis_analysis_significance,
    },
    divisive: {
      title: m.polis_analysis_divisive,
      explanation: m.polis_analysis_divisive_detail,
      note: m.polis_analysis_significance,
    },
    groups: {
      title: m.polis_analysis_opinion_groups,
      explanation: m.polis_analysis_group_formation,
      note: m.polis_analysis_group_summary_help,
    },
    me: {
      title: m.polis_analysis_where_stand,
      explanation: m.polis_analysis_group_formation,
      note: m.polis_analysis_group_ungrouped,
    },
    survey: {
      title: m.polis_analysis_survey_results,
      explanation: m.polis_analysis_survey_denominator,
      note: m.polis_analysis_survey_privacy,
    },
  };
  const topic = $derived(topics[section]);
</script>

<HelpDialog title={topic.title()} dir={getTextDirection()} contextual>
  <p>{topic.explanation()}</p>
  <p class="border-s-2 border-primary-light ps-3 text-sm/relaxed">
    {topic.note()}
  </p>
</HelpDialog>
