<script lang="ts">
  import { landingCopy } from "$components/landing/landing-copy.js";
  import { getLocale, localizeHref } from "#lib/paraglide/runtime.js";
  import GradientLink from "$ui/shared/gradient-link.svelte";
  import Text from "$ui/shared/text.svelte";

  import PolicyPrivacyChoice from "./policy-privacy-choice.svelte";

  let { variant = "policy" }: { variant?: "policy" | "civic" } = $props();
</script>

{#if getLocale() === "en"}
  <section
    class="mt-16 sm:mt-[84px]"
    aria-labelledby="use-case-privacy-heading"
  >
    <h2
      id="use-case-privacy-heading"
      class="text-center text-2xl font-bold tracking-title-md text-ink-darkest"
    >
      {landingCopy.landing_policy_privacy_heading}
    </h2>
    <PolicyPrivacyChoice {variant} />
    <div class="mt-6 flex flex-wrap items-center justify-between gap-3">
      <GradientLink href={localizeHref("/#privacy")} underline>
        {landingCopy.landing_policy_privacy_link} <span aria-hidden="true">→</span>
      </GradientLink>
      {#if variant === "civic"}
        <Text size="sm" class="text-secondary-foreground">
          {landingCopy.landing_civic_trust_open_description}{" "}
          <a
            href="https://github.com/zkorum/agora"
            target="_blank"
            rel="noreferrer"
            class="text-primary-base underline underline-offset-2"
            >{landingCopy.landing_civic_trust_open_link}</a
          >.
        </Text>
      {/if}
    </div>
  </section>
{/if}
