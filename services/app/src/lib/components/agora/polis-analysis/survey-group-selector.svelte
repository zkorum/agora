<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import type {
    PolisGroupCandidate,
    PolisOpinionGroup,
  } from "$logic/agora/polis-analysis.js";

  import ContextContent from "./context-content.svelte";
  import { groupFilter } from "./group-filter.js";
  import OpinionGroupCaption from "./opinion-group-caption.svelte";
  import OpinionGroupMapAndCaption from "./opinion-group-map-and-caption.svelte";

  let {
    candidate,
    participantCount,
    group,
    onselect,
    children,
  }: {
    candidate: Pick<PolisGroupCandidate, "groups" | "myGroupId">;
    participantCount: number;
    group: PolisOpinionGroup | undefined;
    onselect: (id: string | undefined) => void;
    children: Snippet;
  } = $props();
  const filter = $derived(
    groupFilter({
      groups: candidate.groups,
      selected: group?.id,
      all: m.polis_analysis_all_groups(),
    }),
  );
</script>

<p class="text-base text-ink-base">{m.polis_analysis_survey_help()}</p>
<OpinionGroupMapAndCaption
  groups={candidate.groups}
  total={participantCount}
  selected={group?.id}
  myGroupId={candidate.myGroupId}
  showStackedCaption={group !== undefined}
  allowAll
  label={m.polis_analysis_survey_map()}
  {onselect}
>
  {#if group}
    <OpinionGroupCaption {group} />
  {:else}
    <div class="min-w-0 space-y-2">
      <h3 class="text-lg font-semibold">{m.polis_analysis_all_groups()}</h3>
      <p class="max-w-prose text-base wrap-anywhere text-ink-base"
        >{m.polis_analysis_survey_all_description()}</p
      >
    </div>
  {/if}
</OpinionGroupMapAndCaption>
<ContextContent
  items={filter.options}
  selected={filter.value}
  label={m.polis_analysis_survey_filter()}
  onchange={(value: string) => {
    onselect(filter.idFor(value));
  }}
>
  {@render children()}
</ContextContent>
