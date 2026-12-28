<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, localizeHref } from "#lib/paraglide/runtime.js";
  import ConversationTypeGuide from "$components/shared/conversation-type-guide.svelte";
  import PrioritizationMethodPicker from "$components/shared/prioritization-method-picker.svelte";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import FaqDisclosure from "$ui/landing/faq-disclosure.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  import { getFaqContent } from "./faq-content.js";
  import { facilitationSkillFilename, facilitationSkillHref } from "./links.js";

  let { prioritizationExamples }: { prioritizationExamples: Snippet } =
    $props();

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
    scroll-mt-24 px-4 py-12
    sm:px-8
    md:py-20
  "
>
  <div class="mx-auto max-w-[1120px]">
    <div
      class="
        mb-6
        md:mb-8
      "
    >
      <Text element="h2" size="title-sm" weight="bold">
        <GradientText>{m.faq_label()}</GradientText>
      </Text>
    </div>

    <div class="border-y border-border">
      {#each faqGroups as group (group.title)}
        <FaqDisclosure level="group" label={group.title}>
          {#snippet heading()}
            <span>
              <Text size="title-sm" weight="bold" element="span">
                <GradientText>{group.title}</GradientText>
              </Text>
              <Text
                element="span"
                size="xs"
                weight="bold"
                class="mt-1 block text-muted-foreground"
              >
                {formatAmount(group.items.length)}
                {faqContent.questionCountLabel}
              </Text>
            </span>
          {/snippet}

          <div
            class="
              px-2 pb-2
              sm:px-6
            "
          >
            {#each group.items as item (item.question)}
              <FaqDisclosure level="question" label={item.question}>
                {#snippet heading()}
                  <Text size="base" weight="semibold" element="span">
                    {item.question}
                  </Text>
                {/snippet}
                {#each item.answer
                  .split("\n\n")
                  .filter(Boolean) as paragraph, index (index)}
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
                          <strong>{bullet.lead}</strong>
                          {bullet.description}
                        </Text>
                      </li>
                    {/each}
                  </ul>
                {/if}
                {#if item.conversationGuide}
                  <div class="mt-4 max-w-[820px]">
                    <ConversationTypeGuide />
                  </div>
                {/if}
                {#if item.closing}
                  {#each item.closing.split("\n\n") as paragraph, index (index)}
                    <Text
                      size="base"
                      class="mt-4 max-w-[820px] text-secondary-foreground"
                    >
                      {#if index === 0 && item.closingLead}
                        <strong class="me-1">{item.closingLead}</strong>
                      {/if}{@render linkedText(paragraph)}
                    </Text>
                  {/each}
                {/if}
                {#if item.prioritizationGuide === "examples"}
                  {@render prioritizationExamples()}
                {:else if item.prioritizationGuide === "picker"}
                  <PrioritizationMethodPicker showHeading={false} />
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
              </FaqDisclosure>
            {/each}
          </div>
        </FaqDisclosure>
      {/each}
    </div>
  </div>
</section>
