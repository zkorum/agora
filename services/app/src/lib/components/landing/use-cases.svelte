<script lang="ts">
  import events from "#lib/assets/use-cases/communities-and-events.webp";
  import organizations from "#lib/assets/use-cases/organizations.webp";
  import policymaking from "#lib/assets/use-cases/policymaking.webp";
  import consultations from "#lib/assets/use-cases/public-consultations.webp";
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  import { type UseCase, useCases } from "./use-case-content.js";

  const illustrations = {
    "policy-and-research": policymaking,
    "civic-engagement": consultations,
    organizations,
    "communities-and-events": events,
  } satisfies Record<UseCase["slug"], string>;
</script>

<section
  id="usecases"
  class="
    scroll-mt-24 px-4 pt-12 wrap-anywhere
    sm:px-8 sm:pt-20
  "
>
  <div class="mx-auto max-w-280">
    <Text element="h2" size="title-sm" weight="bold">
      <GradientText>{m.usecases_label()}</GradientText>
    </Text>
    <Text size="base" class="mt-2 mb-8 text-secondary-foreground">
      {m.landing_use_cases_intro()}
    </Text>

    <div
      class="
        grid gap-5
        lg:grid-cols-2
      "
    >
      {#each useCases as useCase (useCase.slug)}
        <a
          href={localizeHref(`/use-cases/${useCase.slug}`)}
          class="
            group grid items-center gap-4 rounded-2xl border
            border-gradient-border-light-purple bg-background p-4
            hover:border-primary-light
            focus-visible:outline-2 focus-visible:outline-offset-4
            focus-visible:outline-primary-base
            motion-safe:transition-colors
            sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-6
          "
        >
          <img
            src={illustrations[useCase.slug]}
            alt=""
            loading="lazy"
            decoding="async"
            width="480"
            height="480"
            class="
              aspect-square h-auto w-40 justify-self-center rounded-xl
              object-cover
            "
          />
          <div class="min-w-0 py-2">
            <Text element="h3" size="lg" weight="bold">
              <GradientText>{useCase.label()}</GradientText>
            </Text>
            <Text size="base" class="mt-1 text-secondary-foreground">
              {useCase.description()}
            </Text>
            <Text
              size="sm"
              weight="semibold"
              class="
                mt-3 text-primary-dark
                group-hover:underline
              "
            >
              {m.landing_view_use_case()}
            </Text>
          </div>
        </a>
      {/each}
    </div>
  </div>
</section>
