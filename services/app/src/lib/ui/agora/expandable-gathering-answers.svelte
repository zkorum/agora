<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import {
    type AnsweredGatheringField,
    getGatheringExcerpt,
  } from "$logic/agora/gathering-format.js";
  import ExpansionToggle from "$ui/shared/expansion-toggle.svelte";

  import GatheringAnswerList from "./gathering-answer-list.svelte";

  let { fields }: { fields: readonly AnsweredGatheringField[] } = $props();
  const id = $props.id();
  // Bound the whole response, not each field independently. Render one
  // semantic list: a hidden measurement copy would duplicate private answers.
  const preview = $derived(
    fields.slice(0, 2).map((field) => {
      const text = field.value.trim();
      return {
        ...field,
        value: getGatheringExcerpt({
          text,
          locale: getLocale(),
          limit: 96,
          // Keep two short lines together, including multi-code-point emoji.
          singleLine: text.split(/\r\n|[\n\r\u2028\u2029]/u, 3).length > 2,
        }),
      };
    }),
  );
  const hasMore = $derived(
    fields.length > preview.length ||
      preview.some(
        (field, index) => field.value !== fields[index].value.trim(),
      ),
  );
  let expanded = $state(false);
</script>

<div class="min-w-0 scroll-mt-[calc(var(--analysis-sticky-top,0px)+0.5rem)]">
  <div {id}>
    <GatheringAnswerList fields={expanded ? fields : preview} />
  </div>
  {#if hasMore}
    <ExpansionToggle
      variant="quiet"
      contentId={id}
      bind:expanded
      label={expanded ? m.common_see_less() : m.common_see_more()}
    />
  {/if}
</div>
