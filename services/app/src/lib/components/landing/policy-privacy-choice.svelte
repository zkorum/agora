<script lang="ts">
  import { landingCopy } from "$components/landing/landing-copy.js";
  import { onMount } from "svelte";

  import Text from "$ui/shared/text.svelte";

  type Visibility = "private" | "public";
  let { variant = "policy" }: { variant?: "policy" | "civic" } = $props();
  const isCivic = $derived(variant === "civic");

  const options = [
    {
      value: "private",
      label: () => landingCopy.landing_policy_visibility_private,
      icon: "icon-[lucide--eye-off]",
    },
    {
      value: "public",
      label: () => landingCopy.landing_policy_visibility_public,
      icon: "icon-[lucide--globe]",
    },
  ] as const;
  const publicContexts = $derived(
    isCivic
      ? [
          () => landingCopy.landing_civic_assemblies,
          () => landingCopy.landing_civic_public_consultations,
          () => landingCopy.landing_civic_public_budgeting,
        ]
      : [
          () => landingCopy.landing_policy_public_political,
          () => landingCopy.landing_policy_public_expert,
          () => landingCopy.landing_policy_public_commitments,
        ],
  );
  const privateContexts = $derived(
    isCivic
      ? [
          () => landingCopy.landing_civic_private_peacebuilding,
          () => landingCopy.landing_civic_private_sensitive,
          () => landingCopy.landing_civic_private_vulnerable,
        ]
      : [
          () => landingCopy.landing_policy_private_whistleblower,
          () => landingCopy.landing_policy_private_sensitive,
          () => landingCopy.landing_policy_private_research,
        ],
  );

  interface Detail {
    icon: string;
    heading: () => string;
    description: () => string;
    upcoming: boolean;
    link?: { label: () => string; href: string; suffix: () => string };
  }

  const privateDetails = $derived<Detail[]>([
    {
      icon: "icon-[lucide--shield-check]",
      heading: () => landingCopy.landing_policy_anonymous_verification,
      description: isCivic
        ? () => landingCopy.landing_civic_trust_verified_description
        : () => landingCopy.landing_policy_anonymous_verification_description,
      upcoming: false,
    },
    {
      icon: "icon-[lucide--lock-keyhole]",
      heading: () => landingCopy.landing_policy_encryption_heading,
      description: () => landingCopy.landing_policy_encryption_description,
      upcoming: true,
    },
  ]);
  const publicDetails = $derived<Detail[]>([
    {
      icon: "icon-[lucide--shield-check]",
      heading: () => landingCopy.landing_policy_eligibility_heading,
      description: isCivic
        ? () => landingCopy.landing_civic_trust_public_verification
        : () => landingCopy.landing_policy_eligibility_description,
      upcoming: false,
    },
    {
      icon: "icon-[lucide--network]",
      heading: () => landingCopy.landing_policy_censorship_heading,
      description: () => landingCopy.landing_policy_censorship_intro,
      upcoming: false,
      link: {
        label: () => landingCopy.landing_policy_public_network,
        href: "https://dds.xyz/",
        suffix: () => landingCopy.landing_policy_censorship_end,
      },
    },
  ]);

  let visibility = $state<Visibility>("public");
  const isPrivate = $derived(visibility === "private");
  const details = $derived(isPrivate ? privateDetails : publicDetails);
  const contexts = $derived(isPrivate ? privateContexts : publicContexts);
  let preview = $state<HTMLDivElement>();
  let interacted = false;
  let demoTimeout: number | undefined;

  function selectVisibility(value: Visibility) {
    interacted = true;
    window.clearTimeout(demoTimeout);
    visibility = value;
  }

  onMount(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (motion.matches || !preview) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        if (interacted || motion.matches) return;
        demoTimeout = window.setTimeout(() => {
          if (interacted || motion.matches) return;
          visibility = "private";
          demoTimeout = window.setTimeout(() => {
            if (!interacted && !motion.matches) visibility = "public";
          }, 3500);
        }, 2500);
      },
      { threshold: 0.35 },
    );

    observer.observe(preview);
    return () => {
      observer.disconnect();
      window.clearTimeout(demoTimeout);
    };
  });
</script>

<div bind:this={preview} class="mt-6">
  <div
    class="relative mx-auto grid max-w-[21rem] grid-cols-2 rounded-full border p-1 shadow-sm transition-colors duration-300 {isPrivate
      ? 'border-[#3d375d] bg-[#26233f]'
      : 'border-gradient-border-light-purple bg-sky-white'}"
    role="group"
    aria-label={landingCopy.landing_policy_visibility_choice}
  >
    <span
      class="choice-indicator pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full shadow-sm {visibility ===
      'public'
        ? 'translate-x-full bg-primary-base'
        : 'bg-[#ad9fff]'}"
      aria-hidden="true"
    ></span>
    {#each options as option (option.value)}
      <button
        type="button"
        aria-pressed={visibility === option.value}
        onclick={() => selectVisibility(option.value)}
        class="relative flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-full px-2 py-2 text-center text-base font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-primary-base {visibility ===
        option.value
          ? isPrivate
            ? 'text-[#1b1a32]'
            : 'text-sky-white'
          : isPrivate
            ? 'text-[#d9d2f6]'
            : 'text-secondary-foreground'}"
      >
        <span class="{option.icon} size-5 shrink-0" aria-hidden="true"></span>
        {option.label()}
      </button>
    {/each}
  </div>

  <div
    class="mt-8 grid min-h-[180px] items-start gap-8 rounded-2xl border p-6 transition-colors duration-300 motion-reduce:transition-none sm:p-8 md:min-h-[270px] md:grid-cols-2 lg:gap-12 {isPrivate
      ? 'border-[#37335a] bg-[#1b1a32]'
      : 'border-gradient-border-light-purple bg-sky-white/75'}"
  >
    <div>
      {#key visibility}
        <div class="choice-content">
          <Text
            element="h3"
            size="title-sm"
            weight="bold"
            class={visibility === "private"
              ? "text-sky-white"
              : "text-ink-darkest"}
          >
            {visibility === "private"
              ? landingCopy.landing_policy_anonymous_heading
              : landingCopy.landing_policy_public_heading}
          </Text>
          <Text
            size="lg"
            class="mt-3 {visibility === 'private'
              ? 'text-[#ded8f4]'
              : 'text-secondary-foreground'}"
          >
            {#if visibility === "private"}
              {isCivic
                ? landingCopy.landing_civic_trust_private_description
                : landingCopy.landing_policy_anonymous_description}
            {:else}
              {isCivic
                ? landingCopy.landing_civic_trust_public_description
                : landingCopy.landing_policy_public_description}
            {/if}
          </Text>
        </div>
      {/key}
    </div>
    <div
      class="border-t pt-5 md:border-t-0 md:pt-0 {isPrivate
        ? 'border-sky-white/20'
        : 'border-border'}"
    >
      {#key visibility}
        <div class="choice-content space-y-5">
          {#each details as detail (detail.heading)}
            <div class="flex items-start gap-3">
              <span
                class="grid size-10 shrink-0 place-items-center rounded-xl {isPrivate
                  ? 'bg-[#302951] text-[#ad9fff]'
                  : 'bg-primary-lightest text-primary-base'}"
                aria-hidden="true"
              >
                <span class="{detail.icon} size-5"></span>
              </span>
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Text
                    element="h3"
                    size="base"
                    weight="semibold"
                    class={isPrivate ? "text-sky-white" : "text-ink-darkest"}
                  >
                    {detail.heading()}
                  </Text>
                  {#if detail.upcoming}
                    <span
                      class="rounded-full border border-[#8174bd] px-2 py-0.5 text-xs font-semibold text-[#d5caff]"
                      >{landingCopy.landing_policy_encryption_coming_soon}</span
                    >
                  {/if}
                </div>
                <Text
                  size="base"
                  class="mt-1 {isPrivate
                    ? 'text-[#ded8f4]'
                    : 'text-secondary-foreground'}"
                >
                  {detail.description()}{#if detail.link}{" "}
                    <a
                      href={detail.link.href}
                      target="_blank"
                      rel="noreferrer"
                      class="text-primary-base underline underline-offset-2"
                      >{detail.link.label()}</a
                    >{detail.link.suffix()}
                  {/if}
                </Text>
              </div>
            </div>
          {/each}
          <ul class="flex flex-wrap gap-2" role="list">
            {#each contexts as context (context)}
              <li
                class="rounded-full px-3 py-1.5 text-sm font-medium {isPrivate
                  ? 'bg-[#342b56] text-[#e1d9ff]'
                  : 'gradient-chip text-primary-base'}"
              >
                {context()}
              </li>
            {/each}
          </ul>
        </div>
      {/key}
    </div>
  </div>
</div>

<style>
  .choice-indicator {
    transition:
      translate 350ms ease,
      transform 350ms ease,
      background-color 350ms ease;
  }

  .choice-content {
    animation: reveal-choice 300ms ease-out;
  }

  @keyframes reveal-choice {
    from {
      opacity: 0;
      transform: translateY(4px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .choice-indicator {
      transition: none;
    }
    .choice-content {
      animation: none;
    }
  }
</style>
