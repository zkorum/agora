<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import SectionHeading from "$ui/landing/section-heading.svelte";
  import Text from "$ui/shared/text.svelte";

  import OpenSourceDescription from "./open-source-description.svelte";
</script>

<section
  id="privacy"
  class="scroll-mt-24 wrap-anywhere"
  aria-labelledby="privacy-heading"
>
  <div class="mx-auto max-w-280">
    <SectionHeading
      id="privacy-heading"
      label={m.landing_civic_trust_heading()}
    />
    <div
      class="
        grid gap-6
        md:grid-cols-3 md:text-center
      "
    >
      <article class="border-t border-border pt-5">
        <span
          class="
            mb-4 grid size-11 place-items-center rounded-xl bg-primary-lightest
            text-primary-base
            md:mx-auto
          "
          aria-hidden="true"
        >
          <span class="icon-[lucide--eye-off] size-6"></span>
        </span>
        <Text element="h3" size="lg" weight="semibold" class="text-ink-base">
          {m.landing_civic_trust_private()}
        </Text>
        <Text
          size="base"
          class="mt-2 text-secondary-foreground md:text-balance"
        >
          {m.landing_civic_trust_private_description()}
        </Text>
      </article>
      <article class="border-t border-border pt-5">
        <span
          class="
            mb-4 grid size-11 place-items-center rounded-xl bg-primary-lightest
            text-primary-base
            md:mx-auto
          "
          aria-hidden="true"
        >
          <span class="icon-[lucide--shield-check] size-6"></span>
        </span>
        <Text element="h3" size="lg" weight="semibold" class="text-ink-base">
          {m.landing_civic_trust_verified()}
        </Text>
        <Text
          size="base"
          class="mt-2 text-secondary-foreground md:text-balance"
        >
          {m.landing_civic_trust_verified_description()}
        </Text>
      </article>
      <article class="border-t border-border pt-5">
        <span
          class="
            mb-4 grid size-11 place-items-center rounded-xl bg-primary-lightest
            text-primary-base
            md:mx-auto
          "
          aria-hidden="true"
        >
          <span class="icon-[lucide--code-xml] size-6"></span>
        </span>
        <Text element="h3" size="lg" weight="semibold" class="text-ink-base">
          {m.landing_civic_trust_open()}
        </Text>
        <Text
          size="base"
          class="mt-2 text-secondary-foreground md:text-balance"
        >
          <OpenSourceDescription />
        </Text>
      </article>
    </div>
  </div>
</section>
