<script lang="ts">
  import { landingCopy } from "$components/landing/landing-copy.js";
  import { onMount } from "svelte";

  import { getLocale } from "#lib/paraglide/runtime.js";
  import GradientButton from "$ui/shared/gradient-button.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  import { appHref } from "./links.js";

  const topics = [
    "climate policy",
    "team roadmaps",
    "AI alignment",
    "city planning",
    "community priorities",
    "research agendas",
  ];

  let topicIndex = $state(0);

  onMount(() => {
    if (getLocale() !== "en") return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number | undefined;

    function updateRotation() {
      window.clearInterval(timer);
      if (reducedMotion.matches) {
        topicIndex = 0;
        return;
      }
      timer = window.setInterval(() => {
        topicIndex = (topicIndex + 1) % topics.length;
      }, 2000);
    }

    updateRotation();
    reducedMotion.addEventListener("change", updateRotation);
    return () => {
      window.clearInterval(timer);
      reducedMotion.removeEventListener("change", updateRotation);
    };
  });
</script>

<section class="w-full px-8 pb-16">
  <div
    class="
      relative mx-auto min-h-[706px] max-w-[1376px] overflow-hidden rounded-3xl
    "
  >
    <enhanced:img
      src="#lib/assets/hero-bg-base.png"
      alt=""
      sizes="min(1376px, 100vw)"
      fetchpriority="high"
      class="absolute inset-0 size-full rounded-3xl object-cover"
    />
    <div
      class="absolute top-0 left-0 h-289.75 w-434.75 scale-y-[-1] rotate-180"
    >
      <enhanced:img
        src="#lib/assets/hero-overlay.png"
        alt=""
        class="size-full object-cover"
      />
    </div>
    <div
      class="
        relative z-10 flex flex-col gap-8 px-4 py-12
        sm:px-12 sm:py-16
        md:max-w-137.5 md:px-20 md:py-24
      "
    >
      <div>
        <h1
          class="text-[clamp(2rem,3vw,2.25rem)] leading-tight font-bold tracking-title-md text-balance"
        >
          <GradientText>{landingCopy.landing_hero_heading}</GradientText>
        </h1>
        <Text size="lg" class="mt-4">
          {#if getLocale() === "en"}
            <span class="sr-only">{landingCopy.landing_hero_description}</span>
            <span aria-hidden="true" class="block lg:w-max">
              <span class="block lg:whitespace-nowrap">
                Use Agora to deliberate in depth and coordinate at scale
              </span>
              <span class="block lg:whitespace-nowrap">
                on
                {#key topicIndex}<em class="rotating-topic"
                    >{topics[topicIndex]}</em
                  >{/key}.
              </span>
            </span>
          {:else}
            {landingCopy.landing_hero_description}
          {/if}
        </Text>
      </div>

      <div>
        <GradientButton href={appHref}>{landingCopy.landing_open_app}</GradientButton>
      </div>
    </div>
  </div>
</section>

<style>
  .rotating-topic {
    animation: rotate-topic 300ms ease-out;
  }

  @keyframes rotate-topic {
    from {
      opacity: 0.3;
    }
    to {
      opacity: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .rotating-topic {
      animation: none;
    }
  }
</style>
