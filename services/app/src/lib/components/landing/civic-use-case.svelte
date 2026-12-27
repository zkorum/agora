<script lang="ts">
  import waterAgencyLogo from "#lib/assets/use-cases/agridelo-adour-garonne.webp";
  import agroToulouseLogo from "#lib/assets/use-cases/agridelo-agrotoulouse.webp";
  import waterBanner from "#lib/assets/use-cases/agridelo-banner.webp";
  import expliciteLogo from "#lib/assets/use-cases/agridelo-explicite.webp";
  import lyfeCatalystLogo from "#lib/assets/use-cases/agridelo-lyfe-catalyst.webp";
  import sociaTerraLogo from "#lib/assets/use-cases/agridelo-socia-terra.webp";
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import OpinionMapFigure from "$ui/landing/opinion-map-figure.svelte";
  import PlanningSection from "$ui/landing/planning-section.svelte";
  import GradientLink from "$ui/shared/gradient-link.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";
  import Text from "$ui/shared/text.svelte";

  import {
    facilitationSkillFilename,
    facilitationSkillHref,
    workshopContactHref,
  } from "./links.js";
  import UseCasePrivacy from "./use-case-privacy.svelte";
  import WatercolorOpinionMap from "./watercolor-opinion-map.svelte";

  const amplifyAddress = "sfcg-amplify-kg";
  const importCounts = () => import("./amplify-counts.svelte");
  let countsModule = $state.raw<ReturnType<typeof importCounts>>();

  function loadCounts() {
    countsModule = importCounts();
  }

  function loadCountsNearViewport(element: HTMLElement) {
    if (typeof IntersectionObserver !== "function") {
      loadCounts();
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        loadCounts();
      },
      { rootMargin: "400px" },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }

  const waterProjectPartners = [
    { name: "AgroToulouse", logo: agroToulouseLogo },
    { name: "Agence de l’eau Adour-Garonne", logo: waterAgencyLogo },
    { name: "Lyfe Catalyst", logo: lyfeCatalystLogo },
    { name: "Explicite Conseil", logo: expliciteLogo },
    { name: "Socia Terra", logo: sociaTerraLogo },
  ];

  const audiences = [
    {
      title: m.landing_civic_government,
      description: m.landing_civic_government_description,
      icon: "icon-[lucide--landmark]",
    },
    {
      title: m.landing_civic_peacebuilding,
      description: m.landing_civic_peacebuilding_description,
      icon: "icon-[lucide--message-square]",
    },
  ];
  const participationScales = [
    {
      label: m.landing_civic_scale_focus,
      color: "border-primary-light",
    },
    {
      label: m.landing_civic_assemblies,
      color: "border-primary-base",
    },
    {
      label: m.landing_civic_scale_national,
      color: "border-brand-blue",
    },
  ];
  const participationFormats = [
    m.landing_civic_scale_format_in_person,
    m.landing_civic_scale_format_hybrid,
    m.landing_civic_scale_format_online,
  ];
  const groups = [
    {
      label: m.landing_civic_group_services,
      bounds: { cx: 265, cy: 178, rx: 220, ry: 100 },
      points: [
        [12, 45],
        [25, 28],
        [31, 65],
        [41, 43],
        [46, 75],
        [52, 35],
        [58, 55],
        [66, 37],
        [67, 68],
        [75, 50],
        [82, 39],
        [94, 44],
        [36, 52],
      ],
    },
    {
      label: m.landing_civic_group_fiscal,
      bounds: { cx: 420, cy: 112, rx: 165, ry: 70 },
      points: [
        [19, 48],
        [32, 30],
        [37, 84],
        [48, 42],
        [56, 77],
        [65, 32],
        [73, 78],
        [82, 45],
        [54, 52],
      ],
    },
    {
      label: m.landing_civic_group_green,
      bounds: { cx: 600, cy: 176, rx: 205, ry: 85 },
      points: [
        [11, 39],
        [18, 52],
        [31, 29],
        [40, 53],
        [47, 73],
        [56, 38],
        [64, 59],
        [72, 25],
        [80, 48],
        [87, 67],
        [53, 56],
      ],
    },
  ];
</script>

{#snippet itemContent(title: string, description: string)}
  <Text element="h3" size="lg" weight="bold" class="mb-1.5 text-ink-darkest"
    >{title}</Text
  >
  <Text size="base" class="text-secondary-foreground">{description}</Text>
{/snippet}

<section
  class="
    mt-14
    sm:mt-[72px]
  "
>
  <Text
    element="h2"
    size="title-md"
    weight="bold"
    class="mb-6 text-balance text-ink-darkest"
    >{m.landing_civic_audience()}</Text
  >
  <div
    class="
      grid gap-6
      sm:grid-cols-2 sm:gap-8
    "
  >
    {#each audiences as item (item.title)}
      <div>
        <span
          class="
            mb-3 grid size-11 place-items-center rounded-full
            bg-primary-lightest text-primary-dark
          "
          aria-hidden="true"
        >
          <span
            class="{item.icon}
              size-5
            "
          ></span>
        </span>
        {@render itemContent(item.title(), item.description())}
      </div>
    {/each}
  </div>
</section>

<section
  class="
    mt-14
    sm:mt-[72px]
  "
>
  <Text
    element="h2"
    size="title-md"
    weight="bold"
    class="mb-2 text-ink-darkest"
  >
    {m.landing_civic_scale_heading()}
  </Text>
  <Text size="lg" class="text-secondary-foreground">
    {m.landing_civic_scale_description()}
  </Text>
  <div
    class="
      mt-8
      sm:mt-10
    "
  >
    <ol
      class="
        relative grid list-none gap-4
        sm:grid-cols-3 sm:gap-6 sm:text-center
      "
    >
      <li
        class="
          pointer-events-none absolute inset-y-0 inset-s-[9px] w-1.5
          rounded-full bg-linear-to-b from-primary-lighter via-primary-base
          to-brand-blue
          sm:inset-x-0 sm:top-[9px] sm:h-1.5 sm:w-full sm:bg-linear-to-r
          sm:rtl:-scale-x-100
        "
        aria-hidden="true"
      ></li>
      {#each participationScales as scale (scale.label)}
        <li
          class="
            relative flex min-w-0 items-center gap-3
            sm:flex-col
          "
        >
          <span
            class="{scale.color}
              size-6 shrink-0 rounded-full border-[3px] bg-background
            "
            aria-hidden="true"
          ></span>
          <Text
            size="base"
            weight="medium"
            class="
              text-balance text-ink-base
              sm:max-w-52
            "
          >
            {scale.label()}
          </Text>
        </li>
      {/each}
    </ol>
    <div
      class="
        mt-7 flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-border
        pt-5
      "
    >
      <Text size="base">{m.landing_civic_scale_format_label()}</Text>
      <ul class="flex flex-wrap gap-2" role="list">
        {#each participationFormats as format (format)}
          <li
            class="
              rounded-chip px-4 py-2 text-sm font-medium text-primary-base
              gradient-chip
            "
          >
            {format()}
          </li>
        {/each}
      </ul>
    </div>
  </div>
</section>

<section
  class="
    mt-14 grid items-center gap-8
    sm:mt-[72px]
    lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.9fr)] lg:gap-12
  "
>
  <OpinionMapFigure
    heading={m.landing_civic_map_question()}
    badge={m.landing_civic_map_example()}
    statement={m.landing_civic_map_statement()}
    support={m.landing_civic_map_support()}
  >
    <WatercolorOpinionMap
      idPrefix="civic"
      groups={groups.map((group) => ({
        ...group,
        label: group.label(),
      }))}
    />
  </OpinionMapFigure>
  <div class="relative isolate">
    <div
      class="
        pointer-events-none absolute -inset-y-14 right-0 -z-10 w-full
        overflow-hidden
        mask-[linear-gradient(to_right,transparent,black_30%,black_90%,transparent),linear-gradient(to_bottom,transparent,black_18%,black_75%,transparent)]
        mask-intersect opacity-65 mix-blend-multiply
        sm:-inset-y-24
      "
      aria-hidden="true"
    >
      <enhanced:img
        src="#lib/assets/citizens-illustration.png"
        alt=""
        loading="lazy"
        sizes="(min-width: 640px) 1450px, 1200px"
        class="
          absolute -top-8 right-0 h-auto w-[1200px] max-w-none
          sm:-top-14 sm:w-[1450px]
        "
      />
    </div>
    <Text
      element="h2"
      size="title-md"
      weight="bold"
      class="mb-3 text-ink-darkest"
    >
      {m.landing_civic_consensus()}
    </Text>
    <Text size="lg" class="text-secondary-foreground">
      {m.landing_civic_consensus_description()}
    </Text>
  </div>
</section>

<section
  class="
    mt-14
    sm:mt-[72px]
  "
>
  <Text
    element="h2"
    size="title-md"
    weight="bold"
    class="mb-6 text-balance text-ink-darkest">{m.landing_civic_cases()}</Text
  >
  <article
    class="
      mb-4 grid overflow-hidden rounded-2xl border border-border bg-sky-white/90
      md:grid-cols-2
    "
  >
    <div
      class="
        relative aspect-2/1 overflow-hidden
        md:aspect-auto
      "
    >
      <img
        src={waterBanner}
        alt={m.landing_civic_water_image_alt()}
        width="1200"
        height="800"
        loading="lazy"
        decoding="async"
        class="absolute inset-0 size-full object-cover object-top"
      />
    </div>
    <div
      class="
        p-6
        sm:p-7
      "
    >
      <Text size="sm" weight="bold" class="mb-2 text-primary-dark uppercase">
        {m.landing_civic_water_label()}
      </Text>
      <Text
        element="h3"
        size="title-sm"
        weight="bold"
        class="mb-3 text-ink-darkest"
      >
        {m.landing_civic_water_title()}
      </Text>
      <Text size="base" class="mb-4 text-secondary-foreground">
        {m.landing_civic_water_description()}
      </Text>
      <GradientLink
        href={localizeHref("/project/agriculture-eau-grand-sud-ouest")}
        underline
      >
        {m.landing_view_agora_project()}
        <span aria-hidden="true">→</span>
      </GradientLink>
      <ul
        class="
          mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-4
        "
        aria-label={m.landing_civic_water_partners()}
        role="list"
      >
        {#each waterProjectPartners as partner (partner.name)}
          <li>
            <img
              src={partner.logo}
              alt={partner.name}
              loading="lazy"
              decoding="async"
              class="h-9 w-auto max-w-24 object-contain"
            />
          </li>
        {/each}
      </ul>
    </div>
  </article>
  <div class="mt-8">
    <h3
      id="civic-discover-more"
      class="mb-4 text-base font-semibold text-ink-darkest"
    >
      {m.landing_civic_discover_more()}
    </h3>
    <div
      class="
        grid gap-6
        md:grid-cols-2
      "
      aria-labelledby="civic-discover-more"
    >
      <article class="flex flex-col border-t border-border pt-5">
        <div class="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <Text size="sm" weight="bold" class="text-primary-dark uppercase">
            {m.landing_civic_kyrgyzstan()}
          </Text>
          <span
            class="
              rounded-full bg-primary-lightest px-2.5 py-1 text-xs
              text-primary-dark
            ">{m.landing_civic_upcoming_case_study()}</span
          >
        </div>
        <Text
          element="h4"
          size="title-sm"
          weight="bold"
          class="mb-2 text-ink-darkest"
        >
          {m.landing_policy_amplify_title()}
        </Text>
        <Text size="base" class="text-secondary-foreground">
          {m.landing_civic_kyrgyzstan_description()}
        </Text>
        <div class="mt-3" {@attach loadCountsNearViewport}>
          {#snippet pending()}
            <Skeleton class="h-5 w-64 max-w-full" />
          {/snippet}
          {#if countsModule}
            {#await countsModule}
              {@render pending()}
            {:then { default: AmplifyCounts }}
              <AmplifyCounts projectAddress={amplifyAddress} {pending} />
            {:catch}
              <ReadRetry
                message={m.project_load_error()}
                loading={false}
                retry={loadCounts}
              />
            {/await}
          {:else}
            {@render pending()}
          {/if}
        </div>
        <div class="mt-auto pt-4">
          <GradientLink
            href={localizeHref(`/project/${amplifyAddress}`)}
            underline
          >
            {m.landing_view_agora_project()}
            <span aria-hidden="true">→</span>
          </GradientLink>
        </div>
      </article>
      <article class="flex flex-col border-t border-border pt-5">
        <Text size="sm" weight="bold" class="mb-2 text-primary-dark uppercase">
          {m.landing_civic_france()}
        </Text>
        <Text
          element="h4"
          size="title-sm"
          weight="bold"
          class="mb-2 text-ink-darkest"
        >
          {m.landing_civic_france_title()}
        </Text>
        <Text size="base" class="text-secondary-foreground">
          {m.landing_civic_france_description()}
        </Text>
        <Text size="sm" weight="semibold" class="mt-3 text-primary-dark">
          {m.landing_civic_france_stats()}
        </Text>
        <div class="mt-auto pt-4">
          <GradientLink
            href={localizeHref("/resources/bloquonstout")}
            underline
          >
            {m.landing_read_case_study()}
            <span aria-hidden="true">→</span>
          </GradientLink>
        </div>
      </article>
    </div>
  </div>
</section>

<UseCasePrivacy variant="civic" />

<PlanningSection
  highlighted
  heading={m.landing_civic_planning()}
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
