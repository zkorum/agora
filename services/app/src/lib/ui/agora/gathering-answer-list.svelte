<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import type { AnsweredGatheringField } from "$logic/agora/gathering-format.js";
  import HighlightedText from "$ui/shared/highlighted-text.svelte";

  let {
    fields,
    search,
    compact = false,
  }: {
    fields: readonly AnsweredGatheringField[];
    search?: string;
    compact?: boolean;
  } = $props();
</script>

{#if fields.length}
  <dl
    class={[
      "grid w-full min-w-0",
      compact ? "@container/answers gap-2" : "gap-4",
    ]}
  >
    {#each fields as field, index (field.fieldId)}
      <div class={compact && index >= 2 ? "@max-sm/answers:hidden" : undefined}>
        <dt
          dir="auto"
          class={[
            "text-sm font-semibold wrap-anywhere text-ink-light",
            compact && "line-clamp-2",
          ]}
        >
          {field.label}
        </dt>
        <dd
          dir="auto"
          class={[
            "wrap-anywhere whitespace-pre-wrap text-ink-dark",
            compact ? "mt-0.5 text-base/6" : "mt-1 text-base/relaxed",
            compact && (fields.length === 1 ? "line-clamp-4" : "line-clamp-2"),
          ]}><HighlightedText text={field.value} {search} /></dd
        >
      </div>
    {/each}
  </dl>
{:else}
  <p>{m.gathering_analysis_no_answers()}</p>
{/if}
