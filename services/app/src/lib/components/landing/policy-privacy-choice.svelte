<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import ExternalTextLink from "$ui/shared/external-text-link.svelte";
  import SegmentedControl from "$ui/shared/segmented-control.svelte";
  import Text from "$ui/shared/text.svelte";
  import type { SegmentedControlItem } from "$ui/shared/view-types.js";

  type Visibility = "private" | "public";
  let { variant = "policy" }: { variant?: "policy" | "civic" } = $props();
  const isCivic = $derived(variant === "civic");

  const publicContexts = $derived(
    isCivic
      ? [
          m.landing_civic_assemblies,
          m.landing_civic_public_consultations,
          m.landing_civic_public_budgeting,
        ]
      : [
          m.landing_policy_public_political,
          m.landing_policy_public_expert,
          m.landing_policy_public_commitments,
        ],
  );
  const privateContexts = $derived(
    isCivic
      ? [
          m.landing_civic_private_peacebuilding,
          m.landing_civic_private_sensitive,
          m.landing_civic_private_vulnerable,
        ]
      : [
          m.landing_policy_private_whistleblower,
          m.landing_policy_private_sensitive,
          m.landing_policy_private_research,
        ],
  );

  interface Detail {
    icon: string;
    heading: () => string;
    description: (() => string) | "network";
    upcoming: boolean;
  }

  const privateDetails = $derived<Detail[]>([
    {
      icon: "icon-[lucide--shield-check]",
      heading: m.landing_policy_anonymous_verification,
      description: isCivic
        ? m.landing_civic_trust_verified_description
        : m.landing_policy_anonymous_verification_description,
      upcoming: false,
    },
    {
      icon: "icon-[lucide--lock-keyhole]",
      heading: m.landing_policy_encryption_heading,
      description: m.landing_policy_encryption_description,
      upcoming: true,
    },
  ]);
  const publicDetails = $derived<Detail[]>([
    {
      icon: "icon-[lucide--shield-check]",
      heading: m.landing_policy_eligibility_heading,
      description: isCivic
        ? m.landing_civic_trust_public_verification
        : m.landing_policy_eligibility_description,
      upcoming: false,
    },
    {
      icon: "icon-[lucide--network]",
      heading: m.landing_policy_censorship_heading,
      description: "network",
      upcoming: false,
    },
  ]);

  let visibility = $state<Visibility>("public");
  const isPrivate = $derived(visibility === "private");
  const details = $derived(isPrivate ? privateDetails : publicDetails);
  const contexts = $derived(isPrivate ? privateContexts : publicContexts);
  function selectVisibility(value: string) {
    if (value === "private" || value === "public") visibility = value;
  }
</script>

<div class="mt-6">
  <SegmentedControl
    label={m.landing_policy_visibility_choice()}
    items={[
      {
        value: "private",
        label: m.landing_policy_visibility_private(),
      },
      { value: "public", label: m.landing_policy_visibility_public() },
    ]}
    appearance="unstyled"
    value={visibility}
    onchange={selectVisibility}
    rootProps={{
      dir: getTextDirection(),
      class: [
        "mx-auto grid max-w-[21rem] grid-cols-2 rounded-full border p-1 shadow-sm motion-safe:transition-colors motion-safe:duration-300 [&>button]:min-h-12 [&>button]:rounded-full [&>button]:px-2 [&>button]:py-2 [&>button]:text-base [&>button]:font-semibold [&>button]:motion-safe:transition-colors",
        isPrivate
          ? "border-primary-light/30 bg-ink-darker [&>button]:text-primary-lightest [&>button[aria-checked=true]]:bg-primary-lighter [&>button[aria-checked=true]]:text-ink-darkest"
          : "border-gradient-border-light-purple bg-sky-white [&>button]:text-secondary-foreground [&>button[aria-checked=true]]:bg-primary-base [&>button[aria-checked=true]]:text-sky-white",
      ],
    }}
  >
    {#snippet itemContent(item: SegmentedControlItem)}
      <span
        class="
          size-5 shrink-0
          {item.value === 'private'
          ? 'icon-[lucide--eye-off]'
          : 'icon-[lucide--globe]'}"
        aria-hidden="true"
      ></span>
      {item.label}
    {/snippet}
  </SegmentedControl>

  <div
    class="
      mt-8 grid min-h-[180px] items-start gap-8 rounded-2xl border p-6
      transition-colors duration-300
      motion-reduce:transition-none
      sm:p-8
      md:min-h-[270px] md:grid-cols-2
      lg:gap-12
      {isPrivate
      ? 'border-primary-light/30 bg-ink-darker'
      : 'border-gradient-border-light-purple bg-sky-white/75'}"
  >
    <div>
      {#key visibility}
        <div class="motion-safe:animate-[fade-in_300ms_ease-out]">
          <Text
            element="h3"
            size="title-sm"
            weight="bold"
            class={visibility === "private"
              ? "text-sky-white"
              : "text-ink-darkest"}
          >
            {visibility === "private"
              ? m.landing_policy_anonymous_heading()
              : m.landing_policy_public_heading()}
          </Text>
          <Text
            size="lg"
            class="
              mt-3
              {visibility === 'private'
              ? 'text-primary-lightest'
              : 'text-secondary-foreground'}"
          >
            {#if visibility === "private"}
              {isCivic
                ? m.landing_civic_trust_private_description()
                : m.landing_policy_anonymous_description()}
            {:else}
              {isCivic
                ? m.landing_civic_trust_public_description()
                : m.landing_policy_public_description()}
            {/if}
          </Text>
        </div>
      {/key}
    </div>
    <div
      class="
        border-t pt-5
        md:border-t-0 md:pt-0
        {isPrivate ? 'border-sky-white/20' : 'border-border'}"
    >
      {#key visibility}
        <div
          class="
            space-y-5
            motion-safe:animate-[fade-in_300ms_ease-out]
          "
        >
          {#each details as detail (detail.heading)}
            <div class="flex items-start gap-3">
              <span
                class="
                  grid size-10 shrink-0 place-items-center rounded-xl
                  {isPrivate
                  ? 'bg-primary-base/20 text-primary-lighter'
                  : 'bg-primary-lightest text-primary-base'}"
                aria-hidden="true"
              >
                <span
                  class="{detail.icon}
                    size-5
                  "
                ></span>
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
                      class="
                        rounded-full border border-primary-light px-2 py-0.5
                        text-xs font-semibold text-primary-lighter
                      ">{m.landing_policy_encryption_coming_soon()}</span
                    >
                  {/if}
                </div>
                <Text
                  size="base"
                  class="
                    mt-1
                    {isPrivate
                    ? 'text-primary-lightest'
                    : 'text-secondary-foreground'}"
                >
                  {#if detail.description === "network"}
                    {#each m.landing_policy_censorship_description.parts() as part, index (index)}
                      {#if part.type === "text"}
                        {part.value}
                      {:else if part.type === "markup-standalone" && part.name === "network"}
                        <ExternalTextLink
                          href="https://dds.xyz/"
                          class="
                            text-primary-dark underline underline-offset-2
                          "
                        >
                          {m.landing_policy_public_network()}
                        </ExternalTextLink>
                      {/if}
                    {/each}
                  {:else}
                    {detail.description()}
                  {/if}
                </Text>
              </div>
            </div>
          {/each}
          <ul class="flex flex-wrap gap-2" role="list">
            {#each contexts as context (context)}
              <li
                class="
                  rounded-full px-3 py-1.5 text-sm font-medium
                  {isPrivate
                  ? 'bg-primary-base/20 text-primary-lightest'
                  : 'text-primary-base gradient-chip'}"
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
