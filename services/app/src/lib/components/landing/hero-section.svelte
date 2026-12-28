<script lang="ts">
  import { prefersReducedMotion } from "svelte/motion";
  import { fade } from "svelte/transition";

  import * as m from "#lib/paraglide/messages.js";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  import AppActions from "./app-actions.svelte";

  const topics = [
    m.landing_hero_climate,
    m.landing_hero_roadmaps,
    m.landing_hero_ai,
    m.landing_hero_cities,
    m.landing_hero_community,
    m.landing_hero_research,
  ];

  let topicIndex = $state(0);

  function rotateTopics() {
    const timer = window.setInterval(() => {
      topicIndex = (topicIndex + 1) % topics.length;
    }, 2000);
    return () => {
      window.clearInterval(timer);
    };
  }
</script>

<section>
  <div
    class="
      relative isolate mx-auto max-w-344 overflow-hidden rounded-3xl
      bg-landing-hero
      lg:min-h-[55vw]
      xl:min-h-176.5
    "
  >
    <div
      class="
        mx-auto flex max-w-xl flex-col gap-6 px-5 pt-10 text-center
        wrap-anywhere
        sm:max-lg:px-12 sm:max-lg:pt-16
        lg:max-w-none lg:gap-8 lg:px-8 lg:pb-20 lg:text-start
        xl:px-20 xl:pb-24
      "
    >
      <div>
        <h1
          class="
            text-[clamp(2rem,3vw,2.25rem)] leading-tight font-bold text-balance
          "
        >
          <GradientText>{m.landing_hero_heading()}</GradientText>
        </h1>
        <Text
          size="lg"
          class="
            mt-4
            lg:max-xl:text-base
          "
        >
          {#if prefersReducedMotion.current}
            {m.landing_hero_description()}
          {:else}
            {@const parts = m.landing_hero_intro.parts()}
            <span class="sr-only">{m.landing_hero_description()}</span>
            <span aria-hidden="true">
              {#each parts as part, position (part)}
                {#if part.type === "text"}
                  {part.value}
                {:else if part.type === "markup-standalone" && part.name === "topic"}
                  {#if position < parts.length - 1}
                    <span class="select-none" {@attach rotateTopics}>
                      {#key topicIndex}
                        <em in:fade={{ duration: 300 }}
                          >{topics[topicIndex]()}</em
                        >
                      {/key}
                    </span>
                  {:else}
                    <span class="inline-grid max-w-full" {@attach rotateTopics}>
                      {#each topics as topic, index (topic)}
                        <em
                          class={[
                            `
                              col-start-1 row-start-1 select-none
                              motion-safe:transition-opacity motion-safe:duration-300
                            `,
                            index !== topicIndex && "opacity-0",
                          ]}>{topic()}</em
                        >
                      {/each}
                    </span>
                  {/if}
                {/if}
              {/each}
            </span>
          {/if}
        </Text>
      </div>
      <AppActions />
    </div>
    <enhanced:img
      src="#lib/assets/hero-overlay.png"
      alt=""
      sizes="(min-width: 1280px) 1739px, (min-width: 1024px) 136vw, 100vw"
      fetchpriority="high"
      class="
        relative -z-10 h-auto w-full -scale-x-100 mask-t-from-85%
        lg:absolute lg:inset-s-0 lg:top-16 lg:w-[136vw] lg:max-w-none
        lg:mask-t-from-95%
        xl:h-289.75 xl:w-434.75 xl:object-cover
        rtl:scale-x-100
      "
    />
  </div>
</section>
