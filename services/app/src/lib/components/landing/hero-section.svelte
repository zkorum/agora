<script lang="ts">
  import { onMount } from "svelte";
  import { prefersReducedMotion } from "svelte/motion";

  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  import AppActions from "./app-actions.svelte";

  const isChinese = $derived(["zh-hans", "zh-hant"].includes(getLocale()));
  const allTopics = [
    m.landing_hero_climate,
    m.landing_hero_roadmaps,
    m.landing_hero_ai,
    m.landing_hero_cities,
    m.landing_hero_community,
    m.landing_hero_research,
  ];
  const topics = $derived(
    isChinese
      ? allTopics.filter(
          (topic) =>
            topic !== m.landing_hero_climate && topic !== m.landing_hero_cities,
        )
      : allTopics,
  );

  let mounted = $state(false);
  let topicIndex = $state(0);
  let paused = $state(false);
  let hovered = $state(false);
  let keyboardFocused = $state(false);

  onMount(() => {
    mounted = true;
  });

  function advanceTopic() {
    topicIndex = (topicIndex + 1) % topics.length;
  }

  function showNextTopic(event: MouseEvent) {
    if (!hovered || event.detail === 0) paused = true;
    advanceTopic();
  }

  function trackPointer(event: PointerEvent) {
    hovered = event.pointerType !== "touch";
  }

  function toggleRotation() {
    paused = !paused;
    if (!paused) {
      hovered = false;
      keyboardFocused = false;
    }
  }

  function rotateTopics() {
    if (prefersReducedMotion.current || paused || hovered || keyboardFocused)
      return;

    const timer = window.setInterval(advanceTopic, 3000);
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
        mx-auto flex max-w-xl flex-col gap-6 px-5 pt-10 text-start wrap-anywhere
        sm:max-lg:px-12 sm:max-lg:pt-16
        lg:max-w-none lg:gap-8 lg:px-8 lg:pb-20
        xl:px-20 xl:pb-24
      "
    >
      <div>
        <h1
          class="
            max-w-[13em] text-[clamp(2rem,3vw,2.25rem)] leading-tight font-bold
            text-balance
            max-sm:text-[min(2rem,calc((100vw-4.5rem)/var(--line-width,11)))]
            [:lang(ar),:lang(fa)]:max-w-[6.5em]
            [:lang(ar),:lang(fa),:lang(he),:lang(zh)]:[--line-width:7.5]
            [:lang(he),:lang(zh)]:max-w-[8em]
            [:lang(ja),:lang(zh)]:break-keep
            [&:lang(ru)]:[--line-width:13]
          "
        >
          <GradientText>{m.landing_hero_heading()}</GradientText>
        </h1>
        <Text
          size="lg"
          class="
            mt-4 max-w-[26em] text-balance whitespace-pre-line
            lg:max-xl:text-base
          "
        >
          {#if !mounted}
            <span class="sr-only">{m.landing_hero_description()}</span>
          {/if}
          <span aria-hidden={!mounted}>
            {#each m.landing_hero_intro.parts() as part (part)}
              {#if part.type === "text"}
                {part.value}
              {:else if part.type === "markup-standalone" && part.name === "topic"}
                <span
                  role="group"
                  {@attach rotateTopics}
                  onpointerenter={trackPointer}
                  onpointerdown={trackPointer}
                  onpointerleave={() => (hovered = false)}
                  onfocusin={(event) => {
                    keyboardFocused =
                      event.target instanceof Element &&
                      event.target.matches(":focus-visible");
                  }}
                  onfocusout={() => (keyboardFocused = false)}
                  class={[
                    "group/examples w-fit max-w-full items-baseline",
                    isChinese ? "inline-flex" : "flex",
                  ]}
                >
                  <Button
                    variant="unstyled"
                    type="button"
                    disabled={!mounted}
                    class="
                      group grid min-w-0 cursor-pointer rounded-sm text-start
                      focus-visible:outline-2 focus-visible:outline-offset-2
                      focus-visible:outline-brand-purple
                      disabled:cursor-default
                    "
                    onclick={showNextTopic}
                  >
                    <span class="sr-only">{m.landing_hero_next()}: </span>
                    {#each topics as topic, index (topic)}
                      <em
                        aria-hidden={index !== topicIndex}
                        class={[
                          `
                            col-start-1 row-start-1 select-none
                            motion-safe:transition-opacity
                            motion-safe:duration-300
                          `,
                          index !== topicIndex && "opacity-0",
                        ]}
                      >
                        {topic()}&nbsp;<span
                          aria-hidden="true"
                          class="
                            icon-[lucide--refresh-cw] size-4 align-middle
                            text-brand-purple/60
                            group-hover:text-brand-purple
                            group-focus-visible:text-brand-purple
                            group-disabled:invisible
                          "
                        ></span></em
                      >
                    {/each}
                  </Button>
                  <Button
                    variant="unstyled"
                    type="button"
                    disabled={!mounted}
                    class={[
                      `
                        grid size-7 shrink-0 cursor-pointer place-items-center
                        self-start rounded-sm text-brand-purple/60
                        hover:text-brand-purple
                        focus-visible:outline-2
                        focus-visible:outline-brand-purple
                        disabled:invisible
                        motion-reduce:hidden
                      `,
                      !paused &&
                        `
                          pointer-events-none opacity-0
                          group-focus-within/examples:pointer-events-auto
                          group-focus-within/examples:opacity-100
                          group-hover/examples:pointer-events-auto
                          group-hover/examples:opacity-100
                        `,
                    ]}
                    aria-label={paused
                      ? m.landing_hero_resume()
                      : m.landing_hero_pause()}
                    onclick={toggleRotation}
                  >
                    <span
                      aria-hidden="true"
                      class={[
                        "size-4",
                        paused ? "icon-[lucide--play]" : "icon-[lucide--pause]",
                      ]}
                    ></span>
                  </Button>
                </span>
              {/if}
            {/each}
          </span>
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
