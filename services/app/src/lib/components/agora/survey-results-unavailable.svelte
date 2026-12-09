<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";

  const uid = $props.id();
  let { headingId = uid }: { headingId?: string } = $props();
</script>

<AnalysisReportSection {headingId} title={m.polis_analysis_survey_results()}>
  <p class="text-base text-ink-base">{m.polis_analysis_no_survey()}</p>
</AnalysisReportSection>
