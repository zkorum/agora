<script lang="ts">
  import { landingCopy } from "$components/landing/landing-copy.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  import ActivityBadge from "./activity-badge.svelte";
  import { facilitationSkillFilename, facilitationSkillHref } from "./links.js";

  const planningLinks = $derived([
    {
      id: "ai-session-planner",
      title: landingCopy.landing_plan_with_ai,
      description: landingCopy.landing_plan_with_ai_hint,
      href: facilitationSkillHref,
      download: facilitationSkillFilename,
      icon: "icon-[lucide--sparkles]",
      surface: "gradient-secondary border-gradient-border-light-purple",
      accent: "text-primary-dark",
    },
    {
      id: "first-session-guide",
      title: landingCopy.landing_first_session_guide,
      description: landingCopy.landing_first_session_guide_hint,
      href: localizeHref("/resources/facilitation-guide"),
      download: undefined,
      icon: "icon-[lucide--book-open]",
      surface: "border-border bg-sky-white/60",
      accent: "text-foreground",
    },
  ]);
</script>

<section id="how-it-works" class="scroll-mt-24 px-8 py-20">
  <div class="mx-auto max-w-[1120px]">
    <Text element="h2" size="title-sm" weight="bold">
      <GradientText>{landingCopy.landing_how_it_works_heading}</GradientText>
    </Text>
    <Text size="lg" class="mt-2 mb-8 text-secondary-foreground">
      {landingCopy.landing_how_it_works_intro}
    </Text>
    <ul class="grid list-none gap-6 md:grid-cols-3" role="list">
      <li class="rounded-2xl border border-border p-6 lg:p-8">
        <ActivityBadge mode="gathering" />
        <Text element="h3" size="title-sm" weight="semibold" class="mt-4 mb-2">
          {landingCopy.landing_gathering_heading}
        </Text>
        <Text size="base">{landingCopy.landing_gathering_description}</Text>
      </li>
      <li class="rounded-2xl border border-border p-6 lg:p-8">
        <ActivityBadge mode="mapping" />
        <Text element="h3" size="title-sm" weight="semibold" class="mt-4 mb-2">
          {landingCopy.landing_mapping_heading}
        </Text>
        <Text size="base">{landingCopy.landing_mapping_description}</Text>
      </li>
      <li class="rounded-2xl border border-border p-6 lg:p-8">
        <ActivityBadge mode="prioritizing" />
        <Text element="h3" size="title-sm" weight="semibold" class="mt-4 mb-2">
          {landingCopy.landing_prioritizing_heading}
        </Text>
        <Text size="base">{landingCopy.landing_prioritizing_description}</Text>
      </li>
    </ul>
    <div class="mt-6 grid gap-3 md:grid-cols-2">
      {#each planningLinks as link (link.id)}
        <a
          href={link.href}
          download={link.download}
          aria-labelledby={link.id}
          aria-describedby={link.id + "-description"}
          class="
            group flex items-start gap-3 rounded-xl border p-4
            transition-colors hover:border-primary-light
            focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary-base
            {link.surface}
          "
        >
          <span
            class="{link.icon} {link.accent} mt-0.5 size-5 shrink-0"
            aria-hidden="true"
          ></span>
          <div class="min-w-0">
            <span
              id={link.id}
              class="{link.accent} block font-semibold group-hover:underline"
            >
              {link.title}
            </span>
            <span
              id={link.id + "-description"}
              class="mt-1 block text-sm text-secondary-foreground"
            >
              {link.description}
            </span>
          </div>
        </a>
      {/each}
    </div>
  </div>
</section>
