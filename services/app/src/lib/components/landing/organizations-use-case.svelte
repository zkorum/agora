<script lang="ts">
  import { landingCopy } from "$components/landing/landing-copy.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import GradientButton from "$ui/shared/gradient-button.svelte";
  import GradientLink from "$ui/shared/gradient-link.svelte";
  import Text from "$ui/shared/text.svelte";
  import WatercolorOpinionMap from "./watercolor-opinion-map.svelte";

  import {
    facilitationSkillFilename,
    facilitationSkillHref,
    workshopContactHref,
  } from "./links.js";

  let { resource }: { resource: string } = $props();

  const benefits = [
    {
      title: () => landingCopy.landing_organizations_easy_heading,
      description: () => landingCopy.landing_organizations_easy_description,
      icon: "icon-[lucide--zap]",
    },
    {
      title: () => landingCopy.landing_organizations_participation_heading,
      description: () => landingCopy.landing_organizations_participation_description,
      icon: "icon-[lucide--users]",
    },
    {
      title: () => landingCopy.landing_organizations_results_heading,
      description: () => landingCopy.landing_organizations_results_description,
      icon: "icon-[lucide--file-text]",
    },
  ];

  const comparisonRows = [
    {
      label: () => landingCopy.landing_organizations_see,
      poll: () => landingCopy.landing_organizations_see_poll,
      agora: () => landingCopy.landing_organizations_see_agora,
    },
    {
      label: () => landingCopy.landing_organizations_outcome,
      poll: () => landingCopy.landing_organizations_outcome_poll,
      agora: () => landingCopy.landing_organizations_outcome_agora,
    },
  ];

  const opinionGroups = [
    {
      name: () => landingCopy.landing_organizations_group_pragmatists,
      participants: "15 (60%)",
      bounds: { cx: 315, cy: 168, rx: 210, ry: 85 },
      points: [
        [7, 25],
        [15, 70],
        [31, 33],
        [44, 35],
        [45, 62],
        [52, 50],
        [57, 42],
        [62, 57],
        [65, 40],
        [70, 55],
        [76, 48],
        [80, 66],
        [84, 37],
        [55, 77],
        [34, 55],
      ],
    },
    {
      name: () => landingCopy.landing_organizations_group_humanists,
      participants: "6 (24%)",
      bounds: { cx: 510, cy: 136, rx: 180, ry: 90 },
      points: [
        [14, 62],
        [36, 46],
        [45, 26],
        [58, 58],
        [71, 42],
        [92, 52],
      ],
    },
  ];
</script>

<section class="mt-14 sm:mt-[72px]">
  <Text element="h2" size="title-md" weight="bold" class="mb-2">
    {landingCopy.landing_organizations_benefits_heading}
  </Text>
  <Text size="lg" class="mb-6 text-secondary-foreground">
    {landingCopy.landing_organizations_benefits_intro}
  </Text>
  <div class="grid gap-4 md:grid-cols-3">
    {#each benefits as item (item.title)}
      <div class="rounded-2xl border border-border bg-sky-white/90 p-6">
        <span
          class="mb-4 grid size-11 place-items-center rounded-xl bg-primary-lightest text-primary-dark"
          aria-hidden="true"
        >
          <span class="{item.icon} size-5"></span>
        </span>
        <Text element="h3" size="lg" weight="bold" class="mb-1"
          >{item.title()}</Text
        >
        <Text size="base" class="text-secondary-foreground"
          >{item.description()}</Text
        >
      </div>
    {/each}
  </div>
</section>

<section
  class="mt-14 grid items-center gap-8 sm:mt-[72px] lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.9fr)] lg:gap-12"
  aria-labelledby="organizations-comparison"
>
  <figure
    class="overflow-hidden rounded-2xl border border-border bg-background shadow-[0_16px_40px_-16px_#5538ee40]"
  >
    <div
      class="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-sky-white px-4 py-3 sm:px-5"
    >
      <Text size="sm" weight="bold"
        >{landingCopy.landing_organizations_map_heading}</Text
      >
      <span
        class="rounded-full bg-primary-lightest px-2.5 py-0.5 text-xs font-semibold text-primary-dark"
      >
        {landingCopy.landing_mapping_mode}
      </span>
    </div>
    <div class="px-3 py-4 sm:px-8 sm:py-5">
      <WatercolorOpinionMap
        idPrefix="organizations"
        groups={opinionGroups.map((group) => ({
          ...group,
          label: group.name(),
        }))}
        unclustered={[
          [7, 69],
          [50, 12],
          [91, 58],
          [53, 94],
        ]}
        unclusteredLabel={landingCopy.landing_organizations_unclustered}
      />
    </div>
    <div
      class="mx-3 mb-4 rounded-xl border border-primary-base/20 bg-sky-white px-3 py-2.5 shadow-sm sm:mx-8 sm:mb-5"
    >
      <Text size="sm">“{landingCopy.landing_organizations_map_statement}”</Text>
      <Text
        size="xs"
        weight="semibold"
        class="mt-1 flex items-center gap-1.5 text-primary-dark"
      >
        <span class="icon-[lucide--check] size-3.5" aria-hidden="true"></span>
        {landingCopy.landing_organizations_map_support}
      </Text>
    </div>
    <figcaption class="sr-only">
      {landingCopy.landing_organizations_map_caption}
    </figcaption>
  </figure>
  <div>
    <h2
      id="organizations-comparison"
      class="mb-2 text-2xl font-bold tracking-title-md"
    >
      {landingCopy.landing_organizations_comparison_heading}
    </h2>
    <Text size="lg" class="mb-4 text-secondary-foreground"
      >{landingCopy.landing_organizations_comparison_intro}</Text
    >
    <dl class="divide-y divide-border">
      {#each comparisonRows as row (row.label)}
        <div class="py-2.5">
          <dt class="mb-1 text-sm font-medium text-secondary-foreground">
            {row.label()}
          </dt>
          <dd class="flex flex-wrap items-center gap-x-1.5 text-base">
            <s class="text-secondary-foreground">{row.poll()}</s>
            <span aria-hidden="true">→</span>
            <span class="font-semibold text-primary-dark">{row.agora()}</span>
          </dd>
        </div>
      {/each}
    </dl>
  </div>
</section>

<section
  class="mt-14 grid items-center gap-6 sm:mt-[72px] md:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] md:gap-10"
>
  <enhanced:img
    src="/static/images/resources/ai-charter-workshop.webp"
    alt=""
    loading="lazy"
    sizes="(min-width: 768px) min(520px, 46vw), 100vw"
    class="aspect-video w-full rounded-2xl object-cover"
  />
  <div class="min-w-0">
    <Text size="sm" weight="bold" class="mb-2 text-primary-dark uppercase">
      {landingCopy.landing_organizations_case_label}
    </Text>
    <figure class="mb-5 border-s-2 border-primary-lighter ps-4">
      <Text size="xs" weight="medium" class="mb-2 text-amber-900">
        {landingCopy.landing_organizations_quote_draft}
      </Text>
      <blockquote>
        <Text size="lg" weight="medium"
          >“{landingCopy.landing_organizations_quote}”</Text
        >
      </blockquote>
      <figcaption class="mt-3">
        <Text size="base" weight="bold">Jean-Lou Fourquet</Text>
        <Text size="sm" class="text-secondary-foreground">
          {landingCopy.landing_organizations_quote_role},
          <GradientLink href="https://lyfe-catalyst.org/" underline>
            Lyfe Catalyst
          </GradientLink>
          · {landingCopy.landing_organizations_quote_partner}
        </Text>
      </figcaption>
    </figure>
    <GradientButton href={localizeHref(resource)}
      >{landingCopy.landing_read_case_study}</GradientButton
    >
  </div>
</section>

<section
  class="mt-14 flex flex-wrap items-center justify-between gap-5 border-t border-border pt-8 pb-4 sm:mt-[72px]"
>
  <div>
    <Text element="h2" size="title-sm" weight="bold" class="mb-1">
      {landingCopy.landing_organizations_planning_heading}
    </Text>
    <Text size="base" class="text-secondary-foreground">
      {landingCopy.landing_organizations_planning_description}
    </Text>
  </div>
  <div class="flex flex-wrap gap-3">
    <GradientButton
      href={facilitationSkillHref}
      download={facilitationSkillFilename}
    >
      {landingCopy.landing_organizations_plan_ai}
    </GradientButton>
    <GradientButton href={workshopContactHref} variant="secondary">
      {landingCopy.landing_organizations_talk}
    </GradientButton>
  </div>
</section>
