<script lang="ts">
  import type { QvPluralConfiguration } from "#lib/api/qv-plural-management.js";
  import * as m from "#lib/paraglide/messages.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";

  let {
    question,
    compact = false,
  }: {
    question: NonNullable<
      QvPluralConfiguration["availableSources"][number]["question"]
    >;
    compact?: boolean;
  } = $props();
  let expanded = $state(false);
</script>

<div class="grid min-w-0 gap-1 text-sm wrap-anywhere">
  <p class="text-ink-light"
    >{m.plural_question_version({
      version: formatExactAmount(question.semanticVersion),
      revision: formatExactAmount(question.revision),
    })}</p
  >
  {#if question.options?.length}
    {#if compact}
      <Button
        variant="ghost"
        size="sm"
        class="justify-self-start"
        aria-expanded={expanded}
        onclick={() => (expanded = !expanded)}
        >{m.project_survey_answer_options()}</Button
      >
    {:else}
      <p class="font-medium">{m.project_survey_answer_options()}</p>
    {/if}
    {#if !compact || expanded}
      <ul class="list-disc ps-5">
        {#each question.options as option, position (`${position}-${option}`)}
          <li><bdi>{option}</bdi></li>
        {/each}
      </ul>
    {/if}
  {/if}
</div>
