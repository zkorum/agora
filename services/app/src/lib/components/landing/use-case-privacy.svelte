<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import GradientLink from "$ui/shared/gradient-link.svelte";
  import Text from "$ui/shared/text.svelte";

  import OpenSourceDescription from "./open-source-description.svelte";
  import PolicyPrivacyChoice from "./policy-privacy-choice.svelte";

  let { variant = "policy" }: { variant?: "policy" | "civic" } = $props();
</script>

<section
  class="
    mt-14
    sm:mt-[72px]
  "
  aria-labelledby="use-case-privacy-heading"
>
  <h2
    id="use-case-privacy-heading"
    class="text-center text-2xl font-bold tracking-ui text-ink-darkest"
  >
    {m.landing_policy_privacy_heading()}
  </h2>
  <PolicyPrivacyChoice {variant} />
  <div class="mt-6 flex flex-wrap items-center justify-between gap-3">
    <GradientLink href={localizeHref("/#privacy")} underline>
      {m.landing_policy_privacy_link()}
      <span aria-hidden="true">→</span>
    </GradientLink>
    {#if variant === "civic"}
      <Text size="sm" class="text-secondary-foreground">
        <OpenSourceDescription />
      </Text>
    {/if}
  </div>
</section>
