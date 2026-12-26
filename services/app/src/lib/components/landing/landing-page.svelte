<script lang="ts">
  import { landingCopy } from "$components/landing/landing-copy.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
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
  import UseCases from "./use-cases.svelte";
  import VideoSection from "./video-section.svelte";
</script>

<HeroSection />
{#if getLocale() === "en"}
  <section class="px-8 text-center" aria-labelledby="coordination-heading">
    <div
      class="relative mx-auto min-h-[460px] max-w-[1376px] overflow-hidden sm:aspect-[3/2] sm:min-h-[560px]"
    >
      <enhanced:img
        src="#lib/assets/citizens-illustration.png"
        alt=""
        loading="lazy"
        sizes="min(1376px, 100vw)"
        class="coordination-art absolute inset-x-0 bottom-0 h-auto w-full"
      />
      <div
        class="relative mx-auto max-w-[820px] px-5 pt-14 pb-40 sm:px-12 sm:pt-24"
      >
        <h2
          id="coordination-heading"
          class="text-[clamp(1.75rem,3vw,2.5rem)] leading-tight font-semibold text-balance text-ink-base"
        >
          <span class="block">{landingCopy.landing_coordination_heading}</span>
          <GradientText>{landingCopy.landing_coordination_emphasis}</GradientText>
        </h2>
        <Text size="lg" class="mx-auto mt-6 max-w-[660px] text-pretty">
          {landingCopy.landing_coordination_description}
        </Text>
        <Text size="lg" class="mx-auto mt-3 max-w-[660px] text-pretty">
          {landingCopy.landing_coordination_resolution}
        </Text>
      </div>
    </div>
  </section>
{/if}
<HowItWorks />
{#if getLocale() === "en"}
  <PrivacySection />
{/if}
<UseCases />
<Testimonials />
<OurTeam />
<CaseStudies />
<FaqSection />
<VideoSection />
<PartnersBar />

<style>
  .coordination-art {
    mix-blend-mode: multiply;
    mask-image:
      linear-gradient(
        to bottom,
        transparent,
        black 14%,
        black 80%,
        transparent
      ),
      linear-gradient(to right, transparent, black 7%, black 93%, transparent);
    mask-composite: intersect;
  }
</style>
