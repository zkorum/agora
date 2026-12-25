<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, localizeHref } from "#lib/paraglide/runtime.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  import { getFaqContent, type PrioritizingMethod } from "./faq-content.js";
  import { facilitationSkillFilename, facilitationSkillHref } from "./links.js";
  import PrioritizingGuide from "./prioritizing-guide.svelte";
  import PrioritizingMethodPicker from "./prioritizing-method-picker.svelte";

  interface AnswerSegment {
    text: string;
    href?: string;
  }

  const markdownLinkPattern =
    /\[([^\]]+)\]\((https?:\/\/[^)\s]+|mailto:[^)\s]+|\/[^)]+)\)/g;

  function parseAnswer(answer: string): AnswerSegment[] {
    const segments: AnswerSegment[] = [];
    let lastIndex = 0;

    for (const match of answer.matchAll(markdownLinkPattern)) {
      const [raw, label, href] = match;
      const index = match.index;

      if (index > lastIndex) {
        segments.push({ text: answer.slice(lastIndex, index) });
      }

      segments.push({ text: label, href });
      lastIndex = index + raw.length;
    }

    if (lastIndex < answer.length) {
      segments.push({ text: answer.slice(lastIndex) });
    }

    return segments.length > 0 ? segments : [{ text: answer }];
  }

  function isExternalHref(href: string) {
    return href.startsWith("http");
  }

  function getSegmentHref(href: string) {
    return href.startsWith("/") ? localizeHref(href) : href;
  }

  const faqContent = $derived(getFaqContent(getLocale()));
  const faqGroups = $derived(faqContent.groups);
  let guideOpen = $state(false);
  let guideMethod = $state<PrioritizingMethod | "compare">("compare");

  function openMethodPreview(method: PrioritizingMethod) {
    guideMethod = method;
    guideOpen = true;
  }
</script>

{#snippet linkedText(answer: string)}
  {#each parseAnswer(answer) as segment, segmentIndex (segmentIndex)}
    {#if segment.href}
      {@const isSkillDownload = segment.href === facilitationSkillHref}
      <a
        href={isSkillDownload
          ? facilitationSkillHref
          : getSegmentHref(segment.href)}
        download={isSkillDownload ? facilitationSkillFilename : undefined}
        target={isExternalHref(segment.href) ? "_blank" : undefined}
        rel={isExternalHref(segment.href) ? "noreferrer" : undefined}
        class="font-semibold text-brand-purple underline underline-offset-2"
      >
        {segment.text}
      </a>
    {:else}
      {segment.text}
    {/if}
  {/each}
{/snippet}

<section
  id="faq"
  class="
    px-4 py-20
    sm:px-8
  "
>
  <div class="mx-auto max-w-[1120px]">
    <div class="mb-12 max-w-[720px]">
      <Text size="base" weight="bold">
        <GradientText>{m.faq_label()}</GradientText>
      </Text>
    </div>

    <div class="max-w-[1040px] border-y border-border">
      {#each faqGroups as group (group.title)}
        <details
          class="
            border-b border-border py-2
            last:border-b-0
          "
        >
          <summary
            class="
              flex cursor-pointer list-none items-center justify-between gap-4
              rounded-lg bg-gradient-light-purple/20 p-5
              sm:px-6
            "
          >
            <div>
              <Text size="title-sm" weight="bold" element="span">
                <GradientText>{group.title}</GradientText>
              </Text>
              <Text size="xs" weight="bold" class="mt-1 text-muted-foreground">
                {formatAmount(group.items.length)}
                {faqContent.questionCountLabel}
              </Text>
            </div>
            <span
              class="
                inline-flex size-8 shrink-0 items-center justify-center
                rounded-full border border-border text-lg leading-none
                text-brand-purple
              "
              aria-hidden="true"
            >
              +
            </span>
          </summary>

          <div
            class="
              px-5 pb-5
              sm:px-6
            "
          >
            {#each group.items as item (item.question)}
              <details
                class="
                  border-t border-border py-5
                  first:border-t-0
                "
              >
                <summary
                  class="
                    flex cursor-pointer list-none items-start justify-between
                    gap-4
                  "
                >
                  <Text size="base" weight="semibold" element="span">
                    {item.question}
                  </Text>
                  <span
                    class="
                      mt-1 inline-flex size-7 shrink-0 items-center
                      justify-center rounded-full border border-border text-base
                      leading-none text-primary-base
                    "
                    aria-hidden="true"
                  >
                    +
                  </span>
                </summary>
                {#each item.answer.split("\n\n") as paragraph, index (index)}
                  <Text
                    size="base"
                    class="mt-4 max-w-[820px] text-secondary-foreground"
                  >
                    {@render linkedText(paragraph)}
                  </Text>
                {/each}
                {#if item.bullets}
                  <ul class="mt-3 max-w-[820px] list-disc space-y-2 ps-5">
                    {#each item.bullets as bullet (bullet.lead)}
                      <li>
                        <Text
                          size="base"
                          element="span"
                          class="text-secondary-foreground"
                        >
                          {#if bullet.preview}
                            {@const method = bullet.preview}
                            <button
                              type="button"
                              class="cursor-pointer font-semibold text-brand-purple underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-primary-base"
                              onclick={() => openMethodPreview(method)}
                            >
                              {bullet.lead}
                            </button>
                          {:else}
                            <strong>{bullet.lead}</strong>
                          {/if}
                          {bullet.description}
                        </Text>
                      </li>
                    {/each}
                  </ul>
                {/if}
                {#if item.closing}
                  {#each item.closing.split("\n\n") as paragraph, index (index)}
                    <Text
                      size="base"
                      class="mt-4 max-w-[820px] text-secondary-foreground"
                    >
                      {#if index === 0 && item.closingLead}<strong
                          >{item.closingLead}</strong
                        >{" "}{/if}{@render linkedText(paragraph)}
                    </Text>
                  {/each}
                {/if}
                {#if item.prioritizingGuide}
                  <PrioritizingGuide
                    bind:open={guideOpen}
                    bind:selected={guideMethod}
                  />
                  <PrioritizingMethodPicker
                    headingId="faq-prioritizing-picker-heading"
                  />
                {/if}
                {#if item.comparison}
                  <div
                    class="
                      mt-6 overflow-hidden rounded-xl border border-border
                    "
                  >
                    <table
                      class="
                        w-full table-fixed border-collapse text-start text-sm
                        wrap-break-word
                      "
                    >
                      <caption class="sr-only">{item.question}</caption>
                      <thead class="bg-gradient-light-purple/20">
                        <tr>
                          <th
                            scope="col"
                            class="
                              w-[44%] px-2 py-3 font-semibold text-foreground
                              sm:px-4
                            "
                          >
                            {item.comparison.firstColumnLabel}
                          </th>
                          {#each item.comparison.columns as column (column)}
                            <th
                              scope="col"
                              class="
                                w-[28%] border-s border-border px-2 py-3
                                font-semibold text-foreground
                                sm:px-4
                              "
                            >
                              {column}
                            </th>
                          {/each}
                        </tr>
                      </thead>
                      <tbody>
                        {#each item.comparison.rows as row (row.feature)}
                          <tr class="border-t border-border align-top">
                            <th
                              scope="row"
                              class="
                                px-2 py-3 font-medium text-foreground
                                sm:px-4
                              "
                            >
                              {row.feature}
                            </th>
                            {#each row.values as value, valueIndex (valueIndex)}
                              <td
                                class="
                                  border-s border-border px-2 py-3
                                  text-secondary-foreground
                                  sm:px-4
                                "
                              >
                                {value}
                              </td>
                            {/each}
                          </tr>
                        {/each}
                      </tbody>
                    </table>
                  </div>
                {/if}
              </details>
            {/each}
          </div>
        </details>
      {/each}
    </div>
  </div>
</section>

<style>
  summary::-webkit-details-marker {
    display: none;
  }

  details > summary > span[aria-hidden="true"] {
    transition: transform 150ms ease;
  }

  details[open] > summary > span[aria-hidden="true"] {
    transform: rotate(45deg);
  }
</style>
