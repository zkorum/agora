<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, localizeHref } from "#lib/paraglide/runtime.js";
  import { afterNavigate, goto, snapshot } from "$app/navigation";
  import { navigating, page } from "$app/state";
  import FaqDisclosure from "$ui/landing/faq-disclosure.svelte";
  import ConversationGuidanceBadge from "$ui/shared/conversation-guidance-badge.svelte";
  import {
    conversationKinds,
    type ConversationViewKind,
  } from "$ui/shared/conversation-kinds.js";
  import CopyLinkButton from "$ui/shared/copy-link-button.svelte";
  import ExternalTextLink from "$ui/shared/external-text-link.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  import AppActions from "./app-actions.svelte";
  import ComparisonTable from "./comparison-table.svelte";
  import {
    type ComparisonSection,
    getComparison,
  } from "./faq-comparison-content.js";

  const comparison = $derived(getComparison(getLocale()));
  const sources = $derived([
    { name: "Agora", href: "https://github.com/zkorum/agora" },
    { name: "Pol.is", href: "https://github.com/compdemocracy/polis" },
    { name: "Pol.is Pro", href: "https://pro.pol.is/" },
    {
      name: "Red Dwarf",
      href: "https://github.com/polis-community/red-dwarf",
    },
    { name: comparison.policyLabel, href: "https://pol.is/privacy" },
  ]);

  let sectionOrder: string[] = [];

  function rememberSection(id: string) {
    sectionOrder = sectionOrder.filter((section) => section !== id);
    sectionOrder.push(id);
  }

  function openSection(hash: string) {
    const id = hash.slice(1);
    if (!id) return;
    const target = document.getElementById(id);
    if (!target?.hasAttribute("data-comparison-section")) return;
    rememberSection(id);
    let disclosure = target.closest("details");
    while (disclosure) {
      disclosure.open = true;
      disclosure = disclosure.parentElement?.closest("details") ?? null;
    }
    return target;
  }

  function toggleSection({
    id,
    details,
  }: {
    id: string;
    details: HTMLDetailsElement;
  }) {
    if (details.open) {
      rememberSection(id);
    } else {
      sectionOrder = sectionOrder.filter(
        (section) => !details.contains(document.getElementById(section)),
      );
    }
    const active = sectionOrder.at(-1);
    const hash = active ? `#${active}` : "";
    if (hash !== location.hash) {
      void goto(`${location.pathname}${location.search}${hash}`, {
        state: page.state,
        shallow: true,
        replace: true,
      });
    }
  }

  let disclosures: HTMLCollectionOf<HTMLDetailsElement>;
  snapshot({
    id: "comparison-article",
    capture: () => ({
      open: Array.from(disclosures, (item) => item.open),
      order: [...sectionOrder],
      top: window.scrollY,
    }),
    restore: ({ open, order, top }) => {
      if (navigating.type !== "popstate") return;
      sectionOrder = [...order];
      Array.from(disclosures).forEach((item, index) => {
        item.open = open[index] ?? false;
      });
      if (window.scrollY !== top) window.scrollTo({ top, behavior: "instant" });
    },
  });

  let resourcesHref = $state(localizeHref("/resources"));
  let canReturn = false;
  afterNavigate(({ type, from, shallow }) => {
    if (shallow) return;
    canReturn = type === "link" && from?.route.id === "/resources";
    if (canReturn && from) {
      resourcesHref = `${from.url.pathname}${from.url.search}${from.url.hash}`;
    }
    if (type !== "popstate") openSection(location.hash)?.scrollIntoView();
  });

  function returnToResources(event: MouseEvent) {
    if (
      !canReturn ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    history.back();
  }
</script>

<svelte:window
  onhashchange={() => {
    canReturn = false;
    openSection(location.hash);
  }}
/>

<article
  {@attach (article: HTMLElement) => {
    disclosures = article.getElementsByTagName("details");
  }}
  class="
    mx-auto max-w-5xl px-4 pb-20 wrap-anywhere
    sm:px-6
  "
>
  <header>
    <a
      href={resourcesHref}
      onclick={returnToResources}
      data-sveltekit-replacestate
      class="
        mb-5 inline-flex items-center gap-2 py-2 text-sm font-semibold
        text-brand-purple
        hover:underline
      "
    >
      <span
        aria-hidden="true"
        class="
          icon-[lucide--arrow-left] size-4
          rtl:rotate-180
        "
      ></span>
      {m.nav_casestudies()}
    </a>
    <Text size="title-md" weight="bold" element="h1" class="mb-4 text-balance">
      <GradientText>{comparison.title}</GradientText>
    </Text>
    <Text size="lg" class="max-w-3xl text-pretty text-secondary-foreground">
      {comparison.answer}
    </Text>
  </header>

  <div class="mt-6">
    <Text size="sm" class="mb-3 text-secondary-foreground">
      {comparison.scope}
    </Text>
    <ComparisonTable
      table={comparison.summary}
      caption={comparison.title}
      onTarget={openSection}
    />
  </div>

  {#snippet disclosure(
    id: string,
    label: string,
    title: Snippet,
    content: Snippet,
    initialOpen = false,
  )}
    <div
      class="
        grid grid-cols-1 border-t border-border
        first:border-t-0
        [&_summary]:items-center
        [&>details]:col-start-1 [&>details]:row-span-2 [&>details]:row-start-1
        [&>details]:grid [&>details]:grid-cols-1 [&>details]:grid-rows-subgrid
      "
    >
      <FaqDisclosure
        level="question"
        {label}
        {initialOpen}
        onManualToggle={(details: HTMLDetailsElement) => {
          toggleSection({ id, details });
        }}
      >
        {#snippet heading()}
          <span class="flex min-w-0 flex-1 items-center gap-3 pe-11">
            {@render title()}
            <span
              aria-hidden="true"
              class="
                ms-auto icon-[lucide--chevron-down] size-5 shrink-0
                text-muted-foreground
                motion-safe:transition-transform
                [[open]>summary>span>&]:rotate-180
              "
            ></span>
          </span>
        {/snippet}
        <div {id} data-comparison-section class="scroll-mt-44 pt-4">
          {@render content()}
        </div>
      </FaqDisclosure>
      <div
        class="
          relative col-start-1 row-start-1 self-center justify-self-end
          pointer-fine:pointer-events-none pointer-fine:opacity-0
          noscript:hidden
          [:focus-within>&]:pointer-events-auto [:focus-within>&]:opacity-100
          [:hover>&]:pointer-events-auto [:hover>&]:opacity-100
          [details[open]+&]:pointer-events-auto [details[open]+&]:mt-5
          [details[open]+&]:opacity-100
        "
      >
        <CopyLinkButton
          url={`${page.url.origin}${page.url.pathname}#${id}`}
          label={`${m.project_workspace_copy_link()} · ${label}`}
        />
      </div>
    </div>
  {/snippet}

  {#snippet activity(kind: ConversationViewKind, id: string, content: Snippet)}
    {#snippet heading()}
      <ConversationGuidanceBadge {kind} />
    {/snippet}
    {@render disclosure(
      id,
      conversationKinds[kind].label(),
      heading,
      content,
      kind === "polis",
    )}
  {/snippet}

  {#snippet checklist(items: readonly string[])}
    <ul class="space-y-2 text-sm text-secondary-foreground">
      {#each items as item (item)}
        <li class="flex items-start gap-2">
          <span
            aria-hidden="true"
            class="icon-[lucide--check] size-5 shrink-0 text-green-darkest"
          ></span>
          {item}
        </li>
      {/each}
    </ul>
  {/snippet}

  {#snippet sections(items: readonly ComparisonSection[])}
    {#each items as section (section.id)}
      {#snippet heading()}
        <span class="flex min-w-0 items-center gap-3 font-semibold">
          <span
            aria-hidden="true"
            class={[section.icon, "size-5 shrink-0 text-brand-purple"]}
          ></span>
          {section.title}
        </span>
      {/snippet}
      {#snippet content()}
        {#if section.note}
          <p
            class="
              mb-4 border-s-2 border-brand-purple/30 ps-3 text-sm/6
              text-secondary-foreground
            "
          >
            <strong class="font-semibold text-foreground">
              {section.note.heading}
            </strong>
            {section.note.detail}
          </p>
        {/if}
        <ComparisonTable table={section.table} caption={section.title} />
      {/snippet}
      {@render disclosure(section.id, section.title, heading, content)}
    {/each}
  {/snippet}

  {#snippet gathering()}
    {@render checklist(comparison.gatheringItems)}
  {/snippet}
  {#snippet mapping()}
    <div
      class="
        border-s-2 border-brand-purple/20 ps-3
        sm:ps-5
      "
    >
      {@render sections(comparison.mappingSections)}
    </div>
  {/snippet}
  {#snippet prioritizing()}
    {@render checklist(comparison.prioritizingItems)}
  {/snippet}

  <div class="[&_summary>span[aria-hidden]]:hidden">
    <Text element="h2" size="title-sm" weight="bold" class="mt-10 mb-4">
      {comparison.jumpLabel}
    </Text>
    <div class="border-y border-border">
      {@render activity("gathering", "gathering", gathering)}
      {@render activity("polis", "mapping", mapping)}
      {@render activity("prioritizing", "prioritization", prioritizing)}
    </div>
    <Text element="h2" size="title-sm" weight="bold" class="mt-10 mb-4">
      {comparison.participationTitle}
    </Text>
    <div class="border-y border-border">
      {@render sections(comparison.participationSections)}
    </div>
    <Text element="h2" size="title-sm" weight="bold" class="mt-10 mb-4">
      {comparison.sharedTitle}
    </Text>
    <div class="border-y border-border">
      {@render sections(comparison.sharedSections)}
    </div>
    <Text element="h2" size="title-sm" weight="bold" class="mt-10 mb-4">
      {comparison.analysisTitle}
    </Text>
    <div class="border-y border-border">
      {@render sections(comparison.analysisSections)}
    </div>
  </div>

  <footer class="mt-8">
    <Text size="sm" weight="semibold">{comparison.sourceLabel}</Text>
    <div class="mt-2 flex flex-wrap gap-x-5 gap-y-1">
      {#each sources as source (source.href)}
        <ExternalTextLink
          href={source.href}
          class="py-2 text-sm text-brand-purple underline underline-offset-4"
        >
          <bdi>{source.name}</bdi>
        </ExternalTextLink>
      {/each}
    </div>
    <div class="mt-10 flex flex-wrap justify-center gap-3">
      <AppActions placement="use-case" />
    </div>
  </footer>
</article>
