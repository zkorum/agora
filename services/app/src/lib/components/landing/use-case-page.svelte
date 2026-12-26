<script lang="ts">
  import { landingCopy } from "$components/landing/landing-copy.js";
  import eventsHero from "#lib/assets/use-cases/communities-and-events-hero-engraving.webp?enhanced";
  import organizationsHero from "#lib/assets/use-cases/organizations-hero-engraving.webp?enhanced";
  import policymakingHero from "#lib/assets/use-cases/policymaking-hero-engraving.webp?enhanced";
  import civicEngagementHero from "#lib/assets/use-cases/public-consultations-hero-engraving.webp?enhanced";
  import GradientButton from "$ui/shared/gradient-button.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  import CivicUseCase from "./civic-use-case.svelte";
  import EventsUseCase from "./events-use-case.svelte";
  import { appHref, workshopContactHref } from "./links.js";
  import OrganizationsUseCase from "./organizations-use-case.svelte";
  import PolicyUseCase from "./policy-use-case.svelte";
  import type { UseCase } from "./use-case-content.js";

  let { useCase }: { useCase: UseCase } = $props();

  const heroArtwork = {
    organizations: organizationsHero,
    "communities-and-events": eventsHero,
    "civic-engagement": civicEngagementHero,
    "policy-and-research": policymakingHero,
  } satisfies Record<UseCase["slug"], typeof eventsHero>;

  const narrowMobileGutters = $derived(
    useCase.slug === "civic-engagement" ||
      useCase.slug === "policy-and-research",
  );
</script>

<section class="pt-8 pb-20 {narrowMobileGutters ? 'px-4 sm:px-8' : 'px-8'}">
  <div class="mx-auto max-w-[1120px]">
    <div
      class="relative isolate overflow-hidden rounded-3xl bg-primary-lightest/40 p-6 pb-48 sm:p-12 sm:pb-56 md:flex md:min-h-[312px] md:items-center md:pb-12 xl:min-h-[370px]"
    >
      <enhanced:img
        src={heroArtwork[useCase.slug]}
        alt=""
        sizes={narrowMobileGutters
          ? "(min-width: 1184px) 1120px, (min-width: 640px) calc(100vw - 64px), calc(100vw - 32px)"
          : "(min-width: 1184px) 1120px, calc(100vw - 64px)"}
        class="pointer-events-none absolute inset-x-0 bottom-0 h-48 w-full object-cover object-right [mask-image:linear-gradient(to_bottom,transparent,black_14%)] sm:h-56 md:inset-0 md:size-full md:[mask-image:none] md:rtl:-scale-x-100"
      />
      <div class="relative max-w-[32rem] md:max-w-[49%]">
        <Text element="h1" size="title-lg" weight="bold">
          <GradientText>{useCase.label()}</GradientText>
        </Text>
        <Text size="title-sm" class="mt-4">
          {useCase.slug === "communities-and-events"
            ? landingCopy.landing_events_intro
            : useCase.slug === "civic-engagement"
              ? landingCopy.landing_civic_intro
              : useCase.slug === "policy-and-research"
                ? landingCopy.landing_policy_intro
                : useCase.description()}
        </Text>
        <div class="mt-6 flex flex-wrap gap-3">
          <GradientButton href={appHref}>{landingCopy.landing_open_app}</GradientButton>
          {#if useCase.slug !== "communities-and-events"}
            <GradientButton href={workshopContactHref} variant="secondary">
              {landingCopy.landing_organizations_talk_team}
            </GradientButton>
          {/if}
        </div>
      </div>
    </div>

    {#if useCase.slug === "communities-and-events"}
      <EventsUseCase />
    {:else if useCase.slug === "organizations"}
      <OrganizationsUseCase resource={useCase.resource} />
    {:else if useCase.slug === "civic-engagement"}
      <CivicUseCase />
    {:else}
      <PolicyUseCase />
    {/if}
  </div>
</section>
