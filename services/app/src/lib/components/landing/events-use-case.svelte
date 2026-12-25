<script lang="ts">
  import { landingCopy } from "$components/landing/landing-copy.js";
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import GradientButton from "$ui/shared/gradient-button.svelte";
  import GradientLink from "$ui/shared/gradient-link.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  import { facilitationSkillFilename, facilitationSkillHref } from "./links.js";

  const steps = [
    {
      title: () => landingCopy.landing_events_participation_heading,
      description: () => landingCopy.landing_events_participation_description,
    },
    {
      title: () => landingCopy.landing_events_discussion_heading,
      description: () => landingCopy.landing_events_discussion_description,
    },
    {
      title: () => landingCopy.landing_events_takeaways_heading,
      description: () => landingCopy.landing_events_takeaways_description,
    },
  ];

  const caseStudies = [
    {
      slug: "untameable-futures-opinion-mapping",
      title: () => landingCopy.landing_events_dreams_heading,
      description: () => landingCopy.landing_events_dreams_description,
    },
    {
      slug: "tech4nature",
      title: () => landingCopy.landing_events_nature_heading,
      description: () => landingCopy.landing_events_nature_description,
    },
  ];
</script>

<section class="mt-12 grid items-start gap-6 md:grid-cols-2 md:gap-12">
  <figure>
    <img
      src="/images/resources/zuzalu-library-chiang-mai-event.webp"
      alt={landingCopy.landing_events_photo_alt}
      width="1280"
      height="958"
      loading="lazy"
      decoding="async"
      class="aspect-[4/3] w-full rounded-2xl object-cover object-[72%_50%]"
    />
    <figcaption class="mt-2 text-sm text-secondary-foreground">
      {landingCopy.landing_events_photo_caption}
    </figcaption>
  </figure>
  <div>
    <Text element="h2" size="title-md" weight="bold" class="mb-6">
      {landingCopy.landing_events_workflow_heading}
    </Text>
    <ol class="grid list-none gap-5" role="list">
      {#each steps as step, index (step.title)}
        <li class="flex items-start gap-4">
          <span
            aria-hidden="true"
            class="grid size-9 shrink-0 place-items-center rounded-full bg-primary-lightest font-semibold text-primary-dark"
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
    <div class="mt-6 sm:ps-[3.25rem]">
      <div class="flex flex-wrap items-center gap-x-4 gap-y-3">
        <GradientButton
          href={facilitationSkillHref}
          download={facilitationSkillFilename}
          variant="soft"
        >
          {landingCopy.landing_plan_with_ai}
        </GradientButton>
        <GradientLink
          href={localizeHref("/resources/facilitation-guide")}
          class="text-sm"
          underline
        >
          {landingCopy.landing_events_guide_link}
        </GradientLink>
      </div>
    </div>
  </div>
</section>

<section class="mt-12">
  <Text element="h2" size="title-md" weight="bold" class="mb-6">
    {landingCopy.landing_events_cases_heading}
  </Text>
  <figure
    class="mb-5 rounded-2xl border border-border bg-sky-white/90 p-6 sm:p-8 lg:p-10"
  >
    <Text size="sm" weight="bold" class="mb-4 text-primary-dark uppercase">
      {landingCopy.landing_events_unesco_heading}
    </Text>
    <blockquote>
      <Text size="title-sm" weight="medium" class="max-w-[54rem]">
        “{landingCopy.landing_events_testimonial}”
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
        {landingCopy.landing_read_case_study}
      </GradientLink>
    </figcaption>
  </figure>
  <div class="grid gap-4 md:grid-cols-2">
    {#each caseStudies as study (study.slug)}
      <a
        href={localizeHref(`/resources/${study.slug}`)}
        class="
          group flex flex-col items-start rounded-2xl border border-border bg-sky-white/90 p-5
          transition-colors hover:border-primary-light
          focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary-base
          sm:p-6
        "
      >
        <Text element="h3" size="lg" weight="bold" class="mb-2">
          <GradientText>{study.title()}</GradientText>
        </Text>
        <Text size="base" class="mb-4">{study.description()}</Text>
        <Text
          size="sm"
          weight="semibold"
          class="mt-auto text-primary-dark group-hover:underline"
        >
          {landingCopy.landing_read_case_study}
        </Text>
      </a>
    {/each}
  </div>
</section>
