<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, localizeHref } from "#lib/paraglide/runtime.js";
  import { snapshot } from "$app/navigation";
  import ConversationTypeGuide from "$components/shared/conversation-type-guide.svelte";
  import PrioritizationMethodPicker from "$components/shared/prioritization-method-picker.svelte";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import FaqDisclosure from "$ui/landing/faq-disclosure.svelte";
  import SectionHeading from "$ui/landing/section-heading.svelte";
  import ExternalTextLink from "$ui/shared/external-text-link.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  import ComparisonTable from "./comparison-table.svelte";
  import {
    comparisonMessages,
    comparisonPath,
  } from "./faq-comparison-content.js";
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

  function getSegmentHref(href: string) {
    return href.startsWith("/") ? localizeHref(href) : href;
  }

  const faqGroups = $derived(getFaqContent(getLocale()).groups);

  let faq: HTMLElement;
  snapshot({
    id: "landing-faq",
    capture: () => ({
      open: Array.from(faq.querySelectorAll("details"), (item) => item.open),
      href: faq.querySelector<HTMLAnchorElement>("a:focus")?.href,
      top: window.scrollY,
    }),
    restore: ({ open, href, top }) => {
      faq.querySelectorAll("details").forEach((item, index) => {
        item.open = open[index] ?? false;
      });
      if (open.some(Boolean) && window.scrollY !== top) {
        window.scrollTo({ top, behavior: "instant" });
      }
      if (!href) return;
      Array.from(faq.querySelectorAll("a"))
        .find((link) => link.href === href && link.getClientRects().length > 0)
        ?.focus();
    },
  });
</script>

{#snippet linkedText(answer: string)}
  {#each parseAnswer(answer) as segment, segmentIndex (segmentIndex)}
    {#if segment.href && /^https?:\/\//.test(segment.href)}
      <ExternalTextLink
        href={segment.href}
        class="font-semibold text-brand-purple underline underline-offset-2"
      >
        {segment.text}
      </ExternalTextLink>
    {:else if segment.href}
      {@const isSkillDownload = segment.href === facilitationSkillHref}
      <a
        href={isSkillDownload
          ? facilitationSkillHref
          : getSegmentHref(segment.href)}
        download={isSkillDownload ? facilitationSkillFilename : undefined}
        class="font-semibold text-brand-purple underline underline-offset-2"
      >
        {segment.text}
      </a>
    {:else}
      {segment.text}
    {/if}
  {/each}
{/snippet}

<section bind:this={faq} id="faq" class="@container scroll-mt-24 wrap-anywhere">
  <div class="mx-auto max-w-[1120px]">
    <SectionHeading label={m.faq_label()} />

    <div>
      {#each faqGroups as group (group.title)}
        {@const count = formatAmount(group.items.length)}
        <FaqDisclosure level="group" label={group.title}>
          {#snippet heading()}
            <span>
              <Text size="title-sm" weight="bold" element="span">
                <GradientText>{group.title}</GradientText>
              </Text>
              <Text
                element="span"
                size="xs"
                weight="medium"
                class="mt-1 block text-muted-foreground"
              >
                {group.items.length === 1
                  ? m.project_survey_one_question({ count })
                  : m.project_survey_many_questions({ count })}
              </Text>
            </span>
          {/snippet}

          <div
            class="
              px-5 pb-2
              sm:px-6
              @max-2xs:px-0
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
                    class="mt-3 max-w-[820px] text-secondary-foreground"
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
                  {@const articlePath = localizeHref(comparisonPath)}
                  <div class="mt-6">
                    <ComparisonTable
                      table={item.comparison}
                      caption={item.question}
                      targetBasePath={articlePath}
                    />
                    <a
                      href={articlePath}
                      class="
                        mt-3 inline-flex items-center gap-2 py-2 font-semibold
                        text-brand-purple underline underline-offset-4
                      "
                    >
                      {comparisonMessages[getLocale()].fullLink}
                      <span
                        aria-hidden="true"
                        class="
                          icon-[lucide--arrow-right] size-5 shrink-0
                          rtl:rotate-180
                        "
                      ></span>
                    </a>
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
