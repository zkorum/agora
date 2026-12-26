<script lang="ts">
  import { prefersReducedMotion } from "svelte/motion";

  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, localizeHref } from "#lib/paraglide/runtime.js";
  import LandingAction from "$ui/landing/landing-action.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  const topics = [
    "climate policy",
    "team roadmaps",
    "AI alignment",
    "city planning",
    "community priorities",
    "research agendas",
  ];

  let topicIndex = $state(0);
  const rotate = $derived(
    getLocale() === "en" && !prefersReducedMotion.current,
  );

  function rotateTopics() {
    const timer = window.setInterval(() => {
      topicIndex = (topicIndex + 1) % topics.length;
    }, 2000);
    return () => {
      window.clearInterval(timer);
    };
  }
</script>

<section
  class="
    px-4
    sm:px-8
  "
>
  <div
    class="
      relative isolate mx-auto max-w-344 overflow-hidden rounded-3xl
      lg:min-h-[clamp(32rem,51vw,44rem)]
    "
  >
    <enhanced:img
      src="#lib/assets/hero-bg-base.png"
      alt=""
      sizes="min(1376px, 100vw)"
      fetchpriority="high"
      class="absolute inset-0 -z-20 size-full object-cover"
    />
    <div
      class="
        mx-auto flex max-w-xl flex-col gap-6 px-5 pt-10 text-center
        wrap-anywhere
        sm:px-12 sm:pt-16
        lg:ms-0 lg:w-1/2 lg:gap-8 lg:py-20 lg:text-start
        xl:ps-20
      "
    >
      <div>
        <h1 class="text-title-md font-bold text-balance">
          <GradientText>{m.landing_hero_heading()}</GradientText>
        </h1>
        <Text size="lg" class="mt-4 text-pretty">
          {#if rotate}
            <span class="sr-only">{m.landing_hero_description()}</span>
            <span aria-hidden="true">
              Use Agora to deliberate in depth and coordinate at scale
              <span class="grid" {@attach rotateTopics}>
                {#each topics as topic, index (topic)}
                  <span
                    class={[
                      `
                        col-start-1 row-start-1
                        motion-safe:transition-opacity motion-safe:duration-300
                      `,
                      index !== topicIndex && "opacity-0",
                    ]}>on <em>{topic}</em>.</span
                  >
                {/each}
              </span>
            </span>
          {:else}
            {m.landing_hero_description()}
          {/if}
        </Text>
      </div>
      <div>
        <LandingAction
          href={localizeHref("/manage")}
          label={m.landing_open_app()}
        />
      </div>
    </div>
    <enhanced:img
      src="#lib/assets/hero-overlay.png"
      alt=""
      sizes="min(1740px, 130vw)"
      fetchpriority="high"
      class="
        relative -z-10 h-auto w-full -scale-x-100 mask-t-from-85%
        lg:absolute lg:inset-s-0 lg:top-0 lg:h-full lg:w-[130%] lg:max-w-none
        lg:mask-t-from-100% lg:mask-r-from-60% lg:mask-r-to-75% lg:object-cover
        lg:object-top
        rtl:scale-x-100
      "
    />
  </div>
</section>
