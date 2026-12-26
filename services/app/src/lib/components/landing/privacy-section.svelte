<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  import OpenSourceDescription from "./open-source-description.svelte";
</script>

<section
  id="privacy"
  class="
    scroll-mt-24 px-4 wrap-anywhere
    sm:px-8
  "
  aria-labelledby="privacy-heading"
>
  <div class="mx-auto max-w-280">
    <h2 id="privacy-heading" class="text-title-sm font-bold tracking-ui">
      <GradientText>{m.landing_civic_trust_heading()}</GradientText>
    </h2>
    <div
      class="
        mt-8 grid gap-6
        md:grid-cols-3
      "
    >
      <article class="border-t border-border pt-5">
        <span
          class="
            mb-4 grid size-11 place-items-center rounded-xl bg-primary-lightest
            text-primary-base
          "
          aria-hidden="true"
        >
          <span class="icon-[lucide--eye-off] size-6"></span>
        </span>
        <Text element="h3" size="lg" weight="semibold" class="text-ink-base">
          {m.landing_civic_trust_private()}
        </Text>
        <Text size="base" class="mt-2 text-secondary-foreground">
          {m.landing_civic_trust_private_description()}
        </Text>
      </article>
      <article class="border-t border-border pt-5">
        <span
          class="
            mb-4 grid size-11 place-items-center rounded-xl bg-primary-lightest
            text-primary-base
          "
          aria-hidden="true"
        >
          <span class="icon-[lucide--shield-check] size-6"></span>
        </span>
        <Text element="h3" size="lg" weight="semibold" class="text-ink-base">
          {m.landing_civic_trust_verified()}
        </Text>
        <Text size="base" class="mt-2 text-secondary-foreground">
          {m.landing_civic_trust_verified_description()}
        </Text>
      </article>
      <article class="border-t border-border pt-5">
        <span
          class="
            mb-4 grid size-11 place-items-center rounded-xl bg-primary-lightest
            text-primary-base
          "
          aria-hidden="true"
        >
          <span class="icon-[lucide--code-xml] size-6"></span>
        </span>
        <Text element="h3" size="lg" weight="semibold" class="text-ink-base">
          {m.landing_civic_trust_open()}
        </Text>
        <Text size="base" class="mt-2 text-secondary-foreground">
          <OpenSourceDescription />
        </Text>
      </article>
    </div>
  </div>
</section>
