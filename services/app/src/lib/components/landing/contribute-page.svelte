<script lang="ts">
  import { landingCopy } from "$components/landing/landing-copy.js";
  import GradientButton from "$ui/shared/gradient-button.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

</script>

<section class="px-4 pt-8 pb-20 sm:px-8">
  <div class="mx-auto max-w-[1120px]">
    <div class="rounded-3xl gradient-secondary p-6 sm:p-12">
      <Text element="h1" size="title-lg" weight="bold">
        <GradientText>{landingCopy.contribute_heading}</GradientText>
      </Text>
      <Text size="title-sm" class="mt-4 max-w-[38rem]">
        {landingCopy.contribute_intro}
      </Text>
    </div>

    <div
      id="contribute-options"
      class="mt-8 grid scroll-mt-24 gap-6 md:grid-cols-2"
    >
      <section
        class="flex flex-col items-start rounded-2xl border border-border p-6 sm:p-8"
      >
        <Text element="h2" size="title-sm" weight="bold">
          {landingCopy.contribute_build_heading}
        </Text>
        <Text size="base" class="mt-3">
          {landingCopy.contribute_build_description}
        </Text>
        <Text size="sm" class="mt-3 mb-6 text-secondary-foreground">
          {landingCopy.contribute_build_requirements}
        </Text>
        <GradientButton
          href="https://github.com/zkorum/agora/blob/main/CONTRIBUTING.md"
          variant="soft"
        >
          {landingCopy.contribute_guide}
        </GradientButton>
      </section>

      <section
        class="flex flex-col items-start rounded-2xl border border-border p-6 sm:p-8"
      >
        <Text element="h2" size="title-sm" weight="bold">
          {landingCopy.contribute_research_heading}
        </Text>
        <Text size="base" class="mt-3">
          {landingCopy.contribute_research_description}
        </Text>
        <Text size="sm" class="mt-3 mb-6 text-secondary-foreground">
          {landingCopy.contribute_research_request}
        </Text>
        <GradientButton
          href="mailto:hello@zkorum.com?subject=Research%20collaboration%20with%20Agora"
          variant="soft"
        >
          {landingCopy.contribute_research_contact}
        </GradientButton>
      </section>
    </div>

  </div>
</section>
