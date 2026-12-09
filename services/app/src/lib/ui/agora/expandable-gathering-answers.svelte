<script lang="ts">
  import { tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import {
    type AnsweredGatheringField,
    getGatheringExcerpt,
  } from "$logic/agora/gathering-format.js";
  import Button from "$ui/shared/button.svelte";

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

  async function toggle(event: MouseEvent & { currentTarget: HTMLElement }) {
    const button = event.currentTarget;
    expanded = !expanded;
    if (!expanded || event.detail === 0) {
      await tick();
      button.scrollIntoView({ block: "nearest" });
    }
  }
</script>

<div {id}>
  <GatheringAnswerList fields={expanded ? fields : preview} />
</div>
{#if hasMore}
  <Button
    variant="quiet"
    size="control"
    class="mt-2"
    aria-expanded={expanded}
    aria-controls={id}
    onclick={toggle}
    >{expanded ? m.common_see_less() : m.common_see_more()}</Button
  >
{/if}
