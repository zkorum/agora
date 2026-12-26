<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, localizeHref } from "#lib/paraglide/runtime.js";
  import LandingAction from "$ui/landing/landing-action.svelte";
  import OpinionMapFigure from "$ui/landing/opinion-map-figure.svelte";
  import PlanningSection from "$ui/landing/planning-section.svelte";
  import GradientLink from "$ui/shared/gradient-link.svelte";
  import Text from "$ui/shared/text.svelte";

  import {
    facilitationSkillFilename,
    facilitationSkillHref,
    workshopContactHref,
  } from "./links.js";
  import WatercolorOpinionMap from "./watercolor-opinion-map.svelte";

  let { resource }: { resource: string } = $props();

  const benefits = [
    {
      title: m.landing_organizations_easy_heading,
      description: m.landing_organizations_easy_description,
      icon: "icon-[lucide--zap]",
    },
    {
      title: m.landing_organizations_participation_heading,
      description: () => m.landing_organizations_participation_description(),
      icon: "icon-[lucide--users]",
    },
    {
      title: m.landing_organizations_results_heading,
      description: m.landing_organizations_results_description,
      icon: "icon-[lucide--file-text]",
    },
  ];

  const comparisonRows = [
    {
      label: m.landing_organizations_see,
      poll: m.landing_organizations_see_poll,
      agora: m.landing_organizations_see_agora,
    },
    {
      label: m.landing_organizations_outcome,
      poll: m.landing_organizations_outcome_poll,
      agora: m.landing_organizations_outcome_agora,
    },
  ];

  const opinionGroups = [
    {
      name: m.landing_organizations_group_pragmatists,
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
      name: m.landing_organizations_group_humanists,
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

<section
  class="
    mt-14
    sm:mt-[72px]
  "
>
  <Text element="h2" size="title-md" weight="bold" class="mb-2">
    {m.landing_organizations_benefits_heading()}
  </Text>
  <Text size="lg" class="mb-6 text-secondary-foreground">
    {m.landing_organizations_benefits_intro()}
  </Text>
  <div
    class="
      grid gap-4
      lg:grid-cols-3
    "
  >
    {#each benefits as item (item.title)}
      <div
        class="
          rounded-2xl border border-border bg-sky-white/90 p-6
          lg:row-span-3 lg:grid lg:grid-rows-subgrid lg:gap-y-0
        "
      >
        <span
          class="
            mb-4 grid size-11 place-items-center rounded-xl bg-primary-lightest
            text-primary-dark
          "
          aria-hidden="true"
        >
          <span
            class="{item.icon}
              size-5
            "
          ></span>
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
  class="
    mt-14 grid items-center gap-8
    sm:mt-[72px]
    lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.9fr)] lg:gap-12
  "
  aria-labelledby="organizations-comparison"
>
  <OpinionMapFigure
    heading={m.landing_organizations_map_heading()}
    badge={m.project_detail_polis()}
    statement={m.landing_organizations_map_statement()}
    support={m.landing_organizations_map_support()}
    caption={m.landing_organizations_map_caption()}
  >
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
      unclusteredLabel={m.landing_organizations_unclustered()}
    />
  </OpinionMapFigure>
  <div>
    <h2
      id="organizations-comparison"
      class="mb-2 text-2xl font-bold tracking-ui"
    >
      {m.landing_organizations_comparison_heading()}
    </h2>
    <Text size="lg" class="mb-4 text-secondary-foreground"
      >{m.landing_organizations_comparison_intro()}</Text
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
  class="
    mt-14 grid items-center gap-6
    sm:mt-[72px]
    md:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] md:gap-10
  "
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
      {m.landing_organizations_case_label()}
    </Text>
    {#if getLocale() === "en"}
      <figure
        id="testimonial"
        class="mb-5 scroll-mt-28 border-s-2 border-primary-lighter ps-4"
      >
        <Text size="xs" weight="medium" class="mb-2 text-amber-900">
          Draft quote, pending Jean-Lou’s approval
        </Text>
        <blockquote>
          <Text size="lg" weight="medium">
            “Endless meetings and loud voices stall projects. With Agora, a team
            can…”
          </Text>
        </blockquote>
        <figcaption class="mt-3">
          <Text size="base" weight="bold">Jean-Lou Fourquet</Text>
          <Text size="sm" class="text-secondary-foreground">
            Co-founder,
            <GradientLink href="https://lyfe-catalyst.org/" underline>
              Lyfe Catalyst
            </GradientLink>
            · Agora partner
          </Text>
        </figcaption>
      </figure>
    {:else}
      <Text element="h2" size="title-md" weight="bold" class="mb-5">
        {m.casestudy_ai_charter_title()}
      </Text>
    {/if}
    <LandingAction
      href={localizeHref(resource)}
      label={m.landing_read_case_study()}
    />
  </div>
</section>

<PlanningSection
  heading={m.landing_organizations_planning_heading()}
  description={m.landing_organizations_planning_description()}
  primary={{
    href: facilitationSkillHref,
    download: facilitationSkillFilename,
    label: m.landing_organizations_plan_ai(),
  }}
  secondary={{
    href: workshopContactHref,
    label: m.landing_organizations_talk(),
  }}
/>
