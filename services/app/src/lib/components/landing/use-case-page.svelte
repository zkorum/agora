<script lang="ts">
  import eventsHero from "#lib/assets/use-cases/communities-and-events-hero-engraving.webp?enhanced";
  import organizationsHero from "#lib/assets/use-cases/organizations-hero-engraving.webp?enhanced";
  import policymakingHero from "#lib/assets/use-cases/policymaking-hero-engraving.webp?enhanced";
  import civicEngagementHero from "#lib/assets/use-cases/public-consultations-hero-engraving.webp?enhanced";
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import LandingAction from "$ui/landing/landing-action.svelte";
  import PageHeading from "$ui/landing/page-heading.svelte";
  import Text from "$ui/shared/text.svelte";

  import CivicUseCase from "./civic-use-case.svelte";
  import EventsUseCase from "./events-use-case.svelte";
  import { workshopContactHref } from "./links.js";
  import OrganizationsUseCase from "./organizations-use-case.svelte";
  import PolicyUseCase from "./policy-use-case.svelte";
  import type {
    ConversationBadgeSnippet,
    UseCase,
  } from "./use-case-content.js";

  let {
    useCase,
    conversationBadge,
  }: { useCase: UseCase; conversationBadge: ConversationBadgeSnippet } =
    $props();

  const heroArtwork = {
    organizations: organizationsHero,
    "communities-and-events": eventsHero,
    "civic-engagement": civicEngagementHero,
    "policy-and-research": policymakingHero,
  } satisfies Record<UseCase["slug"], typeof eventsHero>;
</script>

<section
  class="
    px-4 pt-8 pb-20 wrap-anywhere
    sm:px-8
  "
>
  <div class="mx-auto max-w-[1120px]">
    <div
      class="
        relative isolate overflow-hidden rounded-3xl bg-primary-lightest/40 p-5
        pb-48
        sm:p-10 sm:pb-64
        lg:flex lg:min-h-[320px] lg:items-center lg:pb-10
        xl:min-h-[370px] xl:p-12
      "
    >
      <enhanced:img
        src={heroArtwork[useCase.slug]}
        alt=""
        sizes="(min-width: 1184px) 1120px, (min-width: 640px) calc(100vw - 64px), calc(100vw - 32px)"
        class="
          pointer-events-none absolute inset-x-0 bottom-0 h-48 w-full
          mask-[linear-gradient(to_bottom,transparent,black_14%)] object-cover
          object-right
          sm:h-64
          lg:inset-0 lg:size-full
          lg:mask-[linear-gradient(to_right,transparent_49%,black_62%)]
          rtl:-scale-x-100
        "
      />
      <div
        class="
          relative max-w-152 min-w-0
          lg:max-w-[49%]
        "
      >
        <PageHeading title={useCase.label()} />
        <Text size="title-sm" class="mt-4">
          {useCase.intro()}
        </Text>
        <div class="mt-6 flex flex-wrap gap-3">
          <LandingAction
            href={localizeHref("/manage")}
            label={m.landing_open_app()}
          />
          {#if useCase.slug !== "communities-and-events"}
            <LandingAction
              href={workshopContactHref}
              variant="secondary"
              label={m.landing_organizations_talk_team()}
            />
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
      <PolicyUseCase {conversationBadge} />
    {/if}
  </div>
</section>
