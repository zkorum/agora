<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import {
    type GatheringResponseFormat,
    getGatheringAnswerPreset,
  } from "$logic/agora/gathering-format.js";
  import {
    formatAmount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import Panel from "$ui/shared/panel.svelte";

  let {
    fields,
    children,
  }: {
    fields: Readonly<GatheringResponseFormat>;
    children?: Snippet;
  } = $props();
  const headingId = $props.id();

  function formatAnswerLimit(limit: number): string {
    const preset = getGatheringAnswerPreset(limit);
    if (preset === "short") return m.gathering_format_short();
    if (preset === "long") return m.gathering_format_long();
    const compact = formatAmount(limit);
    const exact = formatExactAmount(limit);
    return m.gathering_format_max_characters({
      limit: compact === exact ? exact : `${compact} (${exact})`,
    });
  }
</script>

<Panel appearance="activity" labelledby={headingId}>
  <header
    class="
      mb-3 grid gap-1.5
      md:mb-6
    "
  >
    <h2 id={headingId} class="text-panel-title font-medium text-ink-dark">
      {m.draft_preview_format()}
    </h2>
    <p class="text-base/6 text-ink-light">{m.gathering_format_help()}</p>
  </header>
  {#if fields.length}
    <ol class="@container/format mb-4 grid gap-3 wrap-anywhere">
      {#each fields as field, index (field.fieldId)}
        <li class="grid min-w-0 gap-2">
          <span class="text-base/6 text-ink-dark">
            {m.gathering_format_field({ number: formatExactAmount(index + 1) })}
          </span>
          <div
            class="
              flex flex-col justify-center gap-1 rounded-xl border
              border-sky-lighter bg-sky-lightest p-4 text-ink-light
              @sm/format:flex-row @sm/format:items-center
              @sm/format:justify-between @sm/format:gap-4
            "
          >
            <span class="min-w-0 text-base/6 font-medium"
              ><bdi>{field.label}</bdi></span
            >
            <span
              class="
                min-w-0 text-xs
                @sm/format:text-end
              "
            >
              {formatAnswerLimit(field.characterLimit)}
            </span>
          </div>
        </li>
      {/each}
    </ol>
  {/if}
  {@render children?.()}
</Panel>
