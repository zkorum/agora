<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { gatheringAnswerLimits } from "$logic/agora/gathering-format.js";
  import { formatCharacterCount } from "$logic/shared/format-amount.js";
  import GatheringAnswerList from "$ui/agora/gathering-answer-list.svelte";
  import type { ConversationViewKind } from "$ui/agora/view-types.js";
  import Field from "$ui/shared/field.svelte";
  import HelpComparisonCard from "$ui/shared/help-comparison-card.svelte";
  import HelpDialog from "$ui/shared/help-dialog.svelte";

  import { countUnicodeCodePoints } from "../../../../../shared/src/shared.js";
  import type { AuthoringContent } from "./conversation-authoring.js";
  import MappingDisplayComparison from "./mapping-display-comparison.svelte";

  let {
    kind,
    dir,
  }: {
    dir: "ltr" | "rtl";
    kind: Exclude<ConversationViewKind, "prioritizing">;
  } = $props();
  const heading = $derived(
    kind === "polis" ? m.draft_preview_display() : m.authoring_gather_format(),
  );
  const gatheringExample = $derived({
    format: [
      {
        fieldId: "title",
        label: m.authoring_title(),
        characterLimit: gatheringAnswerLimits.short,
        required: true,
      },
      {
        fieldId: "description",
        label: m.project_create_body(),
        characterLimit: gatheringAnswerLimits.long,
        required: false,
      },
    ],
    responses: [],
    statements: [],
  } satisfies AuthoringContent);
  let exampleAnswers = $derived<Record<string, string>>({
    title: m.demo_trees(),
    description: m.demo_school_shade(),
  });
</script>

<HelpDialog title={heading} description={m.authoring_demo_help()} {dir}>
  {#if kind === "polis"}
    <MappingDisplayComparison {dir} />
  {:else}
    <div
      class="
        grid gap-3
        md:grid-cols-2
      "
    >
      <HelpComparisonCard
        title={m.authoring_gather_new()}
        description={m.authoring_new_format_help()}
      >
        {#snippet icon()}<span class="icon-[lucide--file-input] size-5"
          ></span>{/snippet}
        <div
          class="
          grid gap-3
          @lg:grid-cols-2
        "
        >
          <div class="grid gap-2.5">
            {#each gatheringExample.format as field (field.fieldId)}
              <Field
                label={field.label}
                multiline={field.characterLimit > gatheringAnswerLimits.short}
                inputProps={{ required: field.required }}
                textareaProps={{ required: field.required }}
                bind:value={
                  () => exampleAnswers[field.fieldId],
                  (value: string) =>
                    (exampleAnswers = {
                      ...exampleAnswers,
                      [field.fieldId]: Array.from(value)
                        .slice(0, field.characterLimit)
                        .join(""),
                    })
                }
                hint={formatCharacterCount({
                  count: countUnicodeCodePoints(exampleAnswers[field.fieldId]),
                  limit: field.characterLimit,
                })}
              />
            {/each}
          </div>
          <div class="rounded-xl border border-sky-lighter bg-sky-white p-4">
            <h4 class="mb-2 font-semibold">{m.authoring_response_preview()}</h4>
            <GatheringAnswerList
              fields={gatheringExample.format.map(({ fieldId, label }) => ({
                fieldId,
                label,
                value: exampleAnswers[fieldId],
              }))}
            />
          </div>
        </div>
      </HelpComparisonCard>
      <HelpComparisonCard
        title={m.gather_amend()}
        description={m.gather_amend_help()}
      >
        {#snippet icon()}<span class="icon-[lucide--square-pen] size-5"
          ></span>{/snippet}
        <div class="grid content-start gap-4">
          <dl class="rounded-lg bg-sky-white p-3">
            <dt class="font-semibold">{m.gather_original()}</dt>
            <dd>{m.demo_trees()}</dd>
          </dl>
          <Field
            label={m.gather_revised()}
            multiline
            value={`${m.demo_trees()} · ${m.demo_school_shade()}`}
          />
        </div>
      </HelpComparisonCard>
    </div>
  {/if}
</HelpDialog>
