<script lang="ts">
  import { landingCopy } from "$components/landing/landing-copy.js";
  import waterAgencyLogo from "#lib/assets/use-cases/agridelo-adour-garonne.webp";
  import agroToulouseLogo from "#lib/assets/use-cases/agridelo-agrotoulouse.webp";
  import waterBanner from "#lib/assets/use-cases/agridelo-banner.webp";
  import expliciteLogo from "#lib/assets/use-cases/agridelo-explicite.webp";
  import lyfeCatalystLogo from "#lib/assets/use-cases/agridelo-lyfe-catalyst.webp";
  import sociaTerraLogo from "#lib/assets/use-cases/agridelo-socia-terra.webp";
  import { getLocale, localizeHref } from "#lib/paraglide/runtime.js";
  import GradientButton from "$ui/shared/gradient-button.svelte";
  import GradientLink from "$ui/shared/gradient-link.svelte";
  import Text from "$ui/shared/text.svelte";

  import UseCasePrivacy from "./use-case-privacy.svelte";
  import WatercolorOpinionMap from "./watercolor-opinion-map.svelte";

  import {
    appHref,
    facilitationSkillFilename,
    facilitationSkillHref,
    workshopContactHref,
  } from "./links.js";

  const waterProjectPartners = [
    { name: "AgroToulouse", logo: agroToulouseLogo },
    { name: "Agence de l’eau Adour-Garonne", logo: waterAgencyLogo },
    { name: "Lyfe Catalyst", logo: lyfeCatalystLogo },
    { name: "Explicite Conseil", logo: expliciteLogo },
    { name: "Socia Terra", logo: sociaTerraLogo },
  ];

  const audiences = [
    {
      title: () => landingCopy.landing_civic_government,
      description: () => landingCopy.landing_civic_government_description,
      icon: "icon-[lucide--landmark]",
    },
    {
      title: () => landingCopy.landing_civic_peacebuilding,
      description: () => landingCopy.landing_civic_peacebuilding_description,
      icon: "icon-[lucide--message-square]",
    },
  ];
  const formats = [
    {
      label: () => landingCopy.landing_civic_in_person,
      title: () => landingCopy.landing_civic_assemblies,
      description: () => landingCopy.landing_civic_assemblies_description,
    },
    {
      label: () => landingCopy.landing_civic_online,
      title: () => landingCopy.landing_civic_large_scale,
      description: () => landingCopy.landing_civic_large_scale_description,
    },
  ];
  const participationScales = [
    { label: () => landingCopy.landing_civic_scale_focus, color: "border-primary-light" },
    { label: () => landingCopy.landing_civic_assemblies, color: "border-primary-base" },
    { label: () => landingCopy.landing_civic_scale_national, color: "border-brand-blue" },
  ];
  const participationFormats = [
    () => landingCopy.landing_civic_scale_format_in_person,
    () => landingCopy.landing_civic_scale_format_hybrid,
    () => landingCopy.landing_civic_scale_format_online,
  ];
  const groups = [
    {
      letter: "A",
      label: () => landingCopy.landing_civic_group_services,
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
      letter: "B",
      label: () => landingCopy.landing_civic_group_fiscal,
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
      letter: "C",
      label: () => landingCopy.landing_civic_group_green,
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

<section class="mt-14 sm:mt-[72px]">
  <Text element="h2" size="title-md" weight="bold" class="mb-6 text-ink-darkest"
    >{landingCopy.landing_civic_audience}</Text
  >
  <div class="grid gap-6 sm:grid-cols-2 sm:gap-8">
    {#each audiences as item (item.title)}
      <div>
        <span
          class="mb-3 grid size-11 place-items-center rounded-full bg-primary-lightest text-primary-dark"
          aria-hidden="true"
        >
          <span class="{item.icon} size-5"></span>
        </span>
        {@render itemContent(item.title(), item.description())}
      </div>
    {/each}
  </div>
</section>

<section class="mt-14 sm:mt-[72px]">
  {#if getLocale() === "en"}
    <Text element="h2" size="title-md" weight="bold" class="mb-2 text-ink-darkest">
      {landingCopy.landing_civic_scale_heading}
    </Text>
    <Text size="lg" class="text-secondary-foreground">
      {landingCopy.landing_civic_scale_description}
    </Text>
    <div class="mt-8 sm:mt-10">
      <ol
        class="relative grid list-none grid-cols-3 gap-2 text-center sm:gap-6"
      >
        <li
          class="pointer-events-none absolute inset-x-0 top-[9px] h-1.5 rounded-full bg-linear-to-r from-primary-lighter via-primary-base to-brand-blue"
          aria-hidden="true"
        ></li>
        {#each participationScales as scale (scale.label)}
          <li class="relative flex min-w-0 flex-col items-center gap-3">
            <span
              class="{scale.color} size-6 rounded-full border-[3px] bg-background"
              aria-hidden="true"
            ></span>
            <Text
              size="base"
              weight="medium"
              class="max-w-[13rem] text-balance text-ink-base"
            >
              {scale.label()}
            </Text>
          </li>
        {/each}
      </ol>
      <div
        class="mt-7 flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-border pt-5"
      >
        <Text size="base">{landingCopy.landing_civic_scale_format_label}</Text>
        <ul class="flex flex-wrap gap-2" role="list">
          {#each participationFormats as format (format)}
            <li
              class="gradient-chip rounded-chip px-4 py-2 text-sm font-medium text-primary-base"
            >
              {format()}
            </li>
          {/each}
        </ul>
      </div>
    </div>
  {:else}
    <Text element="h2" size="title-md" weight="bold" class="mb-6 text-ink-darkest"
      >{landingCopy.landing_civic_formats}</Text
    >
    <div class="grid gap-4 sm:grid-cols-2">
      {#each formats as format (format.title)}
        <div
          class="rounded-2xl border border-border bg-sky-white/90 p-6 sm:p-7"
        >
          <Text size="sm" weight="bold" class="mb-2 text-primary-dark uppercase"
            >{format.label()}</Text
          >
          {@render itemContent(format.title(), format.description())}
        </div>
      {/each}
    </div>
  {/if}
</section>

<section
  class="mt-14 grid items-center gap-8 sm:mt-[72px] lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.9fr)] lg:gap-12"
>
  <figure
    class="overflow-hidden rounded-2xl border border-border bg-background shadow-[0_16px_40px_-16px_#5538ee40]"
  >
    <div
      class="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-sky-white px-4 py-3 sm:px-5"
    >
      <Text size="sm" weight="bold">{landingCopy.landing_civic_map_question}</Text>
      <span
        class="rounded-full bg-primary-lightest px-2.5 py-0.5 text-xs font-semibold text-primary-dark"
        >{landingCopy.landing_civic_map_example}</span
      >
    </div>
    <div class="px-3 py-4 sm:px-8 sm:py-5">
      <WatercolorOpinionMap
        idPrefix="civic"
        groups={groups.map((group) => ({
          ...group,
          label:
            getLocale() === "en"
              ? group.label()
              : "Group " + group.letter,
        }))}
      />
    </div>
    <figcaption
      class="mx-3 mb-4 rounded-xl border border-primary-base/20 bg-sky-white px-3 py-2.5 shadow-sm sm:mx-8 sm:mb-5"
    >
      <Text size="sm">“{landingCopy.landing_civic_map_statement}”</Text>
      <Text
        size="xs"
        weight="semibold"
        class="mt-1 flex items-center gap-1.5 text-primary-dark"
      >
        <span class="icon-[lucide--check] size-3.5" aria-hidden="true"></span>
        {landingCopy.landing_civic_map_support}
      </Text>
    </figcaption>
  </figure>
  <div class="relative isolate">
    <div
      class="consensus-art pointer-events-none absolute -inset-y-14 right-0 -z-10 w-full overflow-hidden sm:-inset-y-24"
      aria-hidden="true"
    >
      <enhanced:img
        src="#lib/assets/citizens-illustration.png"
        alt=""
        loading="lazy"
        sizes="(min-width: 640px) 1450px, 1200px"
        class="absolute -top-8 right-0 h-auto w-[1200px] max-w-none sm:-top-14 sm:w-[1450px]"
      />
    </div>
    <Text element="h2" size="title-md" weight="bold" class="mb-3 text-ink-darkest">
      {landingCopy.landing_civic_consensus}
    </Text>
    <Text size="lg" class="text-secondary-foreground">
      {landingCopy.landing_civic_consensus_description}
    </Text>
  </div>
</section>

<section class="mt-14 sm:mt-[72px]">
  <Text element="h2" size="title-md" weight="bold" class="mb-6 text-ink-darkest"
    >{landingCopy.landing_civic_cases}</Text
  >
  <article
    class="mb-4 grid overflow-hidden rounded-2xl border border-border bg-sky-white/90 md:grid-cols-2"
  >
    <div class="relative aspect-[2/1] overflow-hidden md:aspect-auto">
      <img
        src={waterBanner}
        alt={landingCopy.landing_civic_water_image_alt}
        width="1200"
        height="800"
        loading="lazy"
        decoding="async"
        class="absolute inset-0 size-full object-cover object-top"
      />
    </div>
    <div class="p-6 sm:p-7">
      <Text size="sm" weight="bold" class="mb-2 text-primary-dark uppercase">
        {landingCopy.landing_civic_water_label}
      </Text>
      <Text element="h3" size="title-sm" weight="bold" class="mb-3 text-ink-darkest">
        {landingCopy.landing_civic_water_title}
      </Text>
      <Text size="base" class="mb-4 text-secondary-foreground">
        {landingCopy.landing_civic_water_description}
      </Text>
      <GradientLink
        href={`${appHref}project/agriculture-eau-grand-sud-ouest`}
        underline
      >
        {landingCopy.landing_view_agora_project} <span aria-hidden="true">→</span>
      </GradientLink>
      <ul
        class="mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-4"
        aria-label={landingCopy.landing_civic_water_partners}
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
      {landingCopy.landing_civic_discover_more}
    </h3>
    <div
      class="grid gap-6 md:grid-cols-2"
      aria-labelledby="civic-discover-more"
    >
      <article class="flex flex-col border-t border-border pt-5">
        <div class="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <Text size="sm" weight="bold" class="text-primary-dark uppercase">
            {landingCopy.landing_civic_kyrgyzstan}
          </Text>
          <span
            class="rounded-full bg-primary-lightest px-2.5 py-1 text-xs text-primary-dark"
            >{landingCopy.landing_civic_upcoming_case_study}</span
          >
        </div>
        <Text
          element="h4"
          size="title-sm"
          weight="bold"
          class="mb-2 text-ink-darkest"
        >
          {landingCopy.landing_policy_amplify_title}
        </Text>
        <Text size="base" class="text-secondary-foreground">
          {landingCopy.landing_civic_kyrgyzstan_description}
        </Text>
        <div class="mt-auto pt-4">
          <GradientLink href={`${appHref}project/sfcg-amplify-kg`} underline>
            {landingCopy.landing_view_agora_project} <span aria-hidden="true">→</span>
          </GradientLink>
        </div>
      </article>
      <article class="flex flex-col border-t border-border pt-5">
        <Text size="sm" weight="bold" class="mb-2 text-primary-dark uppercase">
          {landingCopy.landing_civic_france}
        </Text>
        <Text
          element="h4"
          size="title-sm"
          weight="bold"
          class="mb-2 text-ink-darkest"
        >
          {landingCopy.landing_civic_france_title}
        </Text>
        <Text size="base" class="text-secondary-foreground">
          {landingCopy.landing_civic_france_description}
        </Text>
        <Text size="sm" weight="semibold" class="mt-3 text-primary-dark">
          {landingCopy.landing_civic_france_stats}
        </Text>
        <div class="mt-auto pt-4">
          <GradientLink
            href={localizeHref("/resources/bloquonstout")}
            underline
          >
            {landingCopy.landing_read_case_study} <span aria-hidden="true">→</span>
          </GradientLink>
        </div>
      </article>
    </div>
  </div>
</section>

<UseCasePrivacy variant="civic" />

<section
  class="mt-14 flex flex-wrap items-center justify-between gap-5 rounded-3xl bg-primary-lightest p-6 sm:mt-[72px] sm:px-12 sm:py-9"
>
  <div>
    <Text element="h2" size="title-sm" weight="bold" class="mb-1 text-ink-darkest"
      >{landingCopy.landing_civic_planning}</Text
    >
    <Text size="base" class="text-secondary-foreground"
      >{landingCopy.landing_organizations_planning_description}</Text
    >
  </div>
  <div class="flex flex-wrap gap-3">
    <GradientButton
      href={facilitationSkillHref}
      download={facilitationSkillFilename}
      >{landingCopy.landing_organizations_plan_ai}</GradientButton
    >
    <GradientButton href={workshopContactHref} variant="secondary"
      >{landingCopy.landing_organizations_talk}</GradientButton
    >
  </div>
</section>

<style>
  .consensus-art {
    mix-blend-mode: multiply;
    opacity: 0.64;
    mask-image:
      linear-gradient(to right, transparent, black 30%, black 90%, transparent),
      linear-gradient(to bottom, transparent, black 18%, black 75%, transparent);
    mask-composite: intersect;
  }
</style>
