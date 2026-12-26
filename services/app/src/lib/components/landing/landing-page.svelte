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

<HeroSection />
<section
  class="
    px-4 pt-12 text-center
    sm:px-8 sm:pt-20
  "
  aria-labelledby="coordination-heading"
>
  <div class="mx-auto max-w-344">
    <div class="relative z-10 mx-auto max-w-180 wrap-anywhere">
      <h2
        id="coordination-heading"
        class="
          text-title-sm font-semibold text-balance text-ink-base
          sm:text-title-md
        "
      >
        <span class="block">{m.landing_coordination_heading()}</span>
        <GradientText>{m.landing_coordination_emphasis()}</GradientText>
      </h2>
      <Text size="lg" class="mx-auto mt-6 max-w-165 text-pretty">
        {m.landing_coordination_description()}
      </Text>
      <Text size="lg" class="mx-auto mt-3 max-w-165 text-pretty">
        {m.landing_coordination_resolution()}
      </Text>
    </div>
    <enhanced:img
      src="#lib/assets/citizens-illustration.png"
      alt=""
      loading="lazy"
      sizes="min(1376px, 100vw)"
      class="
        mt-[-23%] h-auto w-full mask-y-from-60% mask-x-from-93%
        mix-blend-multiply
        lg:mt-[-30%]
      "
    />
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
