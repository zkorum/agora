<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  import CaseStudies from "./case-studies.svelte";
  import FaqSection from "./faq-section.svelte";
  import HeroSection from "./hero-section.svelte";
  import HowItWorks from "./how-it-works.svelte";
  import OurTeam from "./our-team.svelte";
  import PartnersBar from "./partners-bar.svelte";
  import PrivacySection from "./privacy-section.svelte";
  import Testimonials from "./testimonials.svelte";
  import type { ConversationBadgeSnippet } from "./use-case-content.js";
  import UseCases from "./use-cases.svelte";
  import VideoSection from "./video-section.svelte";

  let {
    prioritizationExamples,
    conversationBadge,
  }: {
    prioritizationExamples: Snippet;
    conversationBadge: ConversationBadgeSnippet;
  } = $props();
</script>

<div
  class="
    flex flex-col gap-18 px-4 pb-12
    sm:gap-24 sm:px-8
    lg:gap-32
  "
>
  <HeroSection />
  <section class="text-center" aria-labelledby="coordination-heading">
    <div
      class="
        mx-auto max-w-344
        lg:grid lg:grid-cols-1
      "
    >
      <div
        class="
          z-10 col-start-1 row-start-1
          lg:pb-[35%]
        "
      >
        <div class="mx-auto max-w-3xl wrap-anywhere">
          <h2
            id="coordination-heading"
            class="
              text-title-sm leading-tight font-semibold text-balance
              text-ink-base
              sm:text-title-md
            "
          >
            <span class="block">{m.landing_coordination_heading()}</span>
            <GradientText>{m.landing_coordination_emphasis()}</GradientText>
          </h2>
          <Text
            size="lg"
            class="
              mx-auto mt-4 max-w-165 text-start text-pretty
              max-sm:text-base/6
              sm:mt-6
            "
          >
            {m.landing_coordination_description()}
          </Text>
          <Text
            size="lg"
            class="
              mx-auto mt-3 max-w-165 text-start text-pretty
              max-sm:text-base/6
            "
          >
            {m.landing_coordination_resolution()}
          </Text>
        </div>
      </div>
      <div
        class="
          col-start-1 row-start-1 self-end
          max-lg:mt-3
        "
      >
        <enhanced:img
          src="#lib/assets/citizens-illustration.png"
          alt=""
          loading="lazy"
          sizes="min(1376px, 100vw)"
          class="
            h-auto w-full mask-t-from-80% mask-x-from-93% mask-b-from-86%
            mix-blend-multiply
          "
        />
      </div>
    </div>
  </section>
  <HowItWorks {conversationBadge} />
  <PrivacySection />
  <UseCases />
  <Testimonials />
  <OurTeam />
  <CaseStudies />
  <FaqSection {prioritizationExamples} />
  <VideoSection />
  <PartnersBar />
</div>
