<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import LandingAction from "$ui/landing/landing-action.svelte";
  import PageHeading from "$ui/landing/page-heading.svelte";
  import Text from "$ui/shared/text.svelte";
</script>

<section
  class="
    px-4 pt-8 pb-20 wrap-anywhere
    sm:px-8
  "
>
  <div class="mx-auto max-w-[1120px]">
    <div
      class="
        rounded-3xl p-6 gradient-secondary
        sm:p-12
      "
    >
      <PageHeading title={m.contribute_heading()} />
      <Text size="title-sm" class="mt-4 max-w-152">
        {m.contribute_intro()}
      </Text>
    </div>

    <div
      id="contribute-options"
      class="
        mt-8 grid scroll-mt-24 gap-6
        md:grid-cols-2
      "
    >
      <section
        class="
          flex flex-col items-start rounded-2xl border border-border p-6
          sm:p-8
        "
      >
        <Text element="h2" size="title-sm" weight="bold">
          {m.contribute_build_heading()}
        </Text>
        <Text size="base" class="mt-3">
          {m.contribute_build_description()}
        </Text>
        <Text size="sm" class="mt-3 mb-6 text-secondary-foreground">
          {m.contribute_build_requirements()}
        </Text>
        <div class="mt-auto w-full">
          <LandingAction
            href="https://github.com/zkorum/agora/blob/main/CONTRIBUTING.md"
            variant="soft"
            label={m.contribute_guide()}
          />
        </div>
      </section>

      <section
        class="
          flex flex-col items-start rounded-2xl border border-border p-6
          sm:p-8
        "
      >
        <Text element="h2" size="title-sm" weight="bold">
          {m.contribute_research_heading()}
        </Text>
        <Text size="base" class="mt-3">
          {m.contribute_research_description()}
        </Text>
        <Text size="sm" class="mt-3 mb-6 text-secondary-foreground">
          {m.contribute_research_request()}
        </Text>
        <div class="mt-auto w-full">
          <LandingAction
            href="mailto:hello@zkorum.com?subject=Research%20collaboration%20with%20Agora"
            variant="soft"
            label={m.contribute_research_contact()}
          />
        </div>
      </section>
    </div>
  </div>
</section>
