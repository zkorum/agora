<script lang="ts">
  import screenshotAuth from "#lib/assets/screenshot-auth.png?enhanced";
  import screenshotDemographics from "#lib/assets/screenshot-demographics.png?enhanced";
  import screenshotPluralVoting from "#lib/assets/screenshot-plural-voting.png?enhanced";
  import screenshotPolis from "#lib/assets/screenshot-polis.png?enhanced";
  import screenshotSensemaker from "#lib/assets/screenshot-sensemaker.png?enhanced";
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import SectionHeading from "$ui/landing/section-heading.svelte";
  import Chip from "$ui/shared/chip.svelte";
  import GradientButton from "$ui/shared/gradient-button.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  const features = [
    {
      id: "polis",
      img: screenshotPolis,
      chip: () => m.facilitators_chip_polis(),
      text: () => m.facilitators_feature_polis(),
    },
    {
      id: "sensemaker",
      img: screenshotSensemaker,
      chip: () => m.facilitators_chip_sensemaker(),
      text: () => m.facilitators_feature_sensemaker(),
    },
    {
      id: "plural-voting",
      img: screenshotPluralVoting,
      chip: () => m.facilitators_chip_plural_voting(),
      text: () => m.facilitators_feature_plural_voting(),
    },
    {
      id: "auth",
      img: screenshotAuth,
      chip: () => m.facilitators_chip_auth(),
      text: () => m.facilitators_feature_auth(),
    },
    {
      id: "demographics",
      img: screenshotDemographics,
      chip: () => m.facilitators_chip_demographics(),
      text: () => m.facilitators_feature_demographics(),
    },
  ];

  const facilitatorSteps = [
    {
      id: "seed",
      title: () => m.facilitators_step_seed_title(),
      description: () => m.facilitators_step_seed_description(),
    },
    {
      id: "collect",
      title: () => m.facilitators_step_collect_title(),
      description: () => m.facilitators_step_collect_description(),
    },
    {
      id: "map",
      title: () => m.facilitators_step_map_title(),
      description: () => m.facilitators_step_map_description(),
    },
    {
      id: "common-ground",
      title: () => m.facilitators_step_common_ground_title(),
      description: () => m.facilitators_step_common_ground_description(),
    },
    {
      id: "prioritize",
      title: () => m.facilitators_step_prioritize_title(),
      description: () => m.facilitators_step_prioritize_description(),
    },
  ];
</script>

<section id="facilitators" class="px-8 py-20">
  <div class="mx-auto max-w-[1120px]">
    <div
      class="
        mb-8 flex flex-col
        md:flex-row md:items-end md:justify-between
      "
    >
      <div class="max-w-[492px]">
        <SectionHeading label={m.facilitators_label()} angle={81} />
        <Text size="title-sm" class="mt-2">
          <GradientText>{m.facilitators_description()}</GradientText>
        </Text>
      </div>
      <div
        class="
          hidden
          md:block
        "
      >
        <GradientButton
          href="https://www.agoracitizen.app/conversation/new/create"
          variant="primary"
        >
          {m.facilitators_cta()}
        </GradientButton>
      </div>
    </div>

    <div
      class="
        mb-8 rounded-2xl bg-gradient-light-purple/25 p-4
        sm:px-5
      "
    >
      <ol
        class="
          grid grid-cols-1 gap-3
          sm:grid-cols-2
          lg:grid-cols-5
        "
      >
        {#each facilitatorSteps as step, index (step.id)}
          <li class="flex min-w-0 gap-2">
            <Text
              size="xs"
              weight="bold"
              leading="tight"
              element="span"
              class="pt-[2px]"
            >
              <GradientText>{String(index + 1).padStart(2, "0")}</GradientText>
            </Text>
            <div class="min-w-0">
              <Text size="sm" weight="bold" leading="tight">
                <GradientText>{step.title()}</GradientText>
              </Text>
              <Text size="xs" class="mt-1 text-secondary-foreground">
                {step.description()}
              </Text>
            </div>
          </li>
        {/each}
      </ol>
    </div>

    <div
      class="
        mb-8 flex flex-col gap-3 border-t border-border pt-5
        sm:flex-row sm:items-center sm:justify-between
      "
    >
      <Text size="sm" class="text-secondary-foreground">
        {m.facilitators_guide_prompt()}
      </Text>
      <GradientButton
        href={localizeHref("/resources/facilitation-guide")}
        variant="soft"
        size="sm"
        trailingIcon="icon-[lucide--arrow-right] size-4 rtl:rotate-180"
        class="shrink-0 gap-2 self-start"
      >
        {m.facilitators_guide_cta()}
      </GradientButton>
    </div>

    <div
      class="
        mb-8 grid grid-cols-1 justify-items-center gap-[13px]
        sm:grid-cols-2
        lg:grid-cols-5
      "
    >
      {#each features as feature (feature.id)}
        <div class="flex w-full max-w-[270px] flex-col gap-[10px]">
          <div
            class="
              flex h-[250px] items-center justify-center overflow-hidden
              bg-linear-[117deg] from-gradient-light-purple from-46%
              to-gradient-light-blue
            "
          >
            <enhanced:img
              src={feature.img}
              alt=""
              sizes="270px"
              class="size-full object-cover"
            />
          </div>
          <Chip>{feature.chip()}</Chip>
          <Text size="base" class="ps-2 text-secondary-foreground">
            {feature.text()}
          </Text>
        </div>
      {/each}
    </div>

    <div
      class="
        flex justify-center
        md:hidden
      "
    >
      <GradientButton
        href="https://www.agoracitizen.app/conversation/new/create"
        variant="primary"
      >
        {m.facilitators_cta()}
      </GradientButton>
    </div>
  </div>
</section>
