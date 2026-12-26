<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import LandingAction from "$ui/landing/landing-action.svelte";
  import GradientLink from "$ui/shared/gradient-link.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  import { facilitationSkillFilename, facilitationSkillHref } from "./links.js";

  const steps = [
    {
      title: m.landing_events_participation_heading,
      description: m.landing_events_participation_description,
    },
    {
      title: m.landing_events_discussion_heading,
      description: m.landing_events_discussion_description,
    },
    {
      title: m.landing_events_takeaways_heading,
      description: m.landing_events_takeaways_description,
    },
  ];

  const caseStudies = [
    {
      slug: "untameable-futures-opinion-mapping",
      title: m.landing_events_dreams_heading,
      description: m.landing_events_dreams_description,
    },
    {
      slug: "tech4nature",
      title: m.landing_events_nature_heading,
      description: m.landing_events_nature_description,
    },
  ];
</script>

<section
  class="
    mt-14 grid items-start gap-6
    sm:mt-[72px]
    lg:grid-cols-2 lg:gap-12
  "
>
  <figure>
    <img
      src="/images/resources/zuzalu-library-chiang-mai-event.webp"
      alt={m.landing_events_photo_alt()}
      width="1280"
      height="958"
      loading="lazy"
      decoding="async"
      class="aspect-4/3 w-full rounded-2xl object-cover object-[72%_50%]"
    />
    <figcaption class="mt-2 text-sm text-secondary-foreground">
      {m.landing_events_photo_caption()}
    </figcaption>
  </figure>
  <div>
    <Text element="h2" size="title-md" weight="bold" class="mb-6">
      {m.landing_events_workflow_heading()}
    </Text>
    <ol class="grid list-none gap-5" role="list">
      {#each steps as step, index (step.title)}
        <li class="flex items-start gap-4">
          <span
            aria-hidden="true"
            class="
              grid size-9 shrink-0 place-items-center rounded-full
              bg-primary-lightest font-semibold text-primary-dark
            "
          >
            {index + 1}
          </span>
          <div class="pt-1">
            <Text element="h3" size="lg" weight="bold">{step.title()}</Text>
            <Text size="base" class="mt-1 text-secondary-foreground">
              {step.description()}
            </Text>
          </div>
        </li>
      {/each}
    </ol>
    <div
      class="
        mt-6
        sm:ps-13
      "
    >
      <div class="flex flex-wrap items-center gap-x-4 gap-y-3">
        <LandingAction
          href={facilitationSkillHref}
          download={facilitationSkillFilename}
          variant="soft"
          label={m.landing_plan_with_ai()}
        />
        <GradientLink
          href={localizeHref("/resources/facilitation-guide")}
          class="text-sm"
          underline
        >
          {m.landing_events_guide_link()}
        </GradientLink>
      </div>
    </div>
  </div>
</section>

<section
  class="
    mt-14
    sm:mt-[72px]
  "
>
  <Text element="h2" size="title-md" weight="bold" class="mb-6">
    {m.landing_events_cases_heading()}
  </Text>
  <figure
    class="
      mb-5 rounded-2xl border border-border bg-sky-white/90 p-6
      sm:p-8
      lg:p-10
    "
  >
    <Text size="sm" weight="bold" class="mb-4 text-primary-dark uppercase">
      {m.landing_events_unesco_heading()}
    </Text>
    <blockquote>
      <Text size="title-sm" weight="medium" class="max-w-216">
        “{m.landing_events_testimonial()}”
      </Text>
    </blockquote>
    <figcaption class="mt-5 flex flex-wrap items-start justify-between gap-4">
      <div>
        <Text size="base" weight="bold">{m.testimonial_nicholas_name()}</Text>
        <Text size="sm" class="text-secondary-foreground"
          >{m.testimonial_nicholas_org()}</Text
        >
      </div>
      <GradientLink
        href={localizeHref("/resources/unesco-mil-alliance")}
        underline
      >
        {m.landing_read_case_study()}
      </GradientLink>
    </figcaption>
  </figure>
  <div
    class="
      grid gap-4
      md:grid-cols-2
    "
  >
    {#each caseStudies as study (study.slug)}
      <a
        href={localizeHref(`/resources/${study.slug}`)}
        class="
          group grid grid-rows-[auto_1fr_auto] items-start rounded-2xl border
          border-border bg-sky-white/90 p-5 transition-colors
          hover:border-primary-light
          focus-visible:outline-2 focus-visible:outline-offset-4
          focus-visible:outline-primary-base
          sm:p-6
          md:row-span-3 md:grid-rows-subgrid md:gap-y-0
        "
      >
        <Text element="h3" size="lg" weight="bold" class="mb-2">
          <GradientText>{study.title()}</GradientText>
        </Text>
        <Text size="base" class="mb-4">{study.description()}</Text>
        <Text
          size="sm"
          weight="semibold"
          class="
            mt-auto text-primary-dark
            group-hover:underline
          "
        >
          {m.landing_read_case_study()}
        </Text>
      </a>
    {/each}
  </div>
</section>
