<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { formatPercent } from "$logic/shared/format-amount.js";
  import PlanningSection from "$ui/landing/planning-section.svelte";
  import Text from "$ui/shared/text.svelte";

  import {
    facilitationSkillFilename,
    facilitationSkillHref,
    workshopContactHref,
  } from "./links.js";
  import type { ConversationBadgeSnippet } from "./use-case-content.js";
  import UseCasePrivacy from "./use-case-privacy.svelte";
  import WatercolorOpinionMap from "./watercolor-opinion-map.svelte";

  let { conversationBadge }: { conversationBadge: ConversationBadgeSnippet } =
    $props();
  const formats = [
    m.landing_policy_roundtables,
    m.landing_policy_multilateral,
    m.landing_policy_summits,
    m.landing_policy_advisory,
    m.landing_policy_panels,
    m.landing_policy_research,
  ];

  const steps = [
    {
      mode: m.project_detail_gathering,
      activity: "gathering",
      title: m.landing_policy_gather,
      description: m.landing_policy_gather_description,
    },
    {
      mode: m.project_detail_polis,
      activity: "polis",
      title: m.landing_policy_map,
      description: m.landing_policy_map_description,
    },
    {
      mode: m.project_detail_prioritization,
      activity: "prioritizing",
      title: m.landing_policy_prioritize,
      description: m.landing_policy_prioritize_description,
    },
  ] as const;

  const proposals = [
    m.landing_policy_proposal_data,
    m.landing_policy_proposal_research,
    m.landing_policy_proposal_partnerships,
  ];

  const groups = [
    {
      label: m.landing_policy_group_rigor,
      bounds: { cx: 315, cy: 165, rx: 210, ry: 90 },
      dot: "bg-primary-base",
      agree: 75,
      points: [
        [18, 43],
        [25, 23],
        [35, 65],
        [46, 35],
        [55, 19],
        [63, 54],
        [72, 33],
        [79, 63],
        [86, 43],
        [25, 76],
        [49, 79],
        [67, 75],
      ],
    },
    {
      label: m.landing_policy_group_impact,
      bounds: { cx: 520, cy: 140, rx: 205, ry: 90 },
      dot: "bg-brand-blue",
      agree: 83,
      points: [
        [14, 46],
        [26, 24],
        [31, 65],
        [39, 43],
        [48, 18],
        [54, 60],
        [63, 35],
        [72, 73],
        [80, 44],
        [46, 82],
        [66, 18],
        [86, 60],
      ],
    },
  ];
</script>

<section
  class="
    mt-14 grid items-start gap-6
    sm:mt-[72px]
    lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)] lg:gap-12
  "
>
  <Text size="lg" class="max-w-120 text-secondary-foreground"
    >{m.landing_policy_audience()}</Text
  >
  <ul
    class="
      grid grid-cols-2 gap-x-4
      sm:gap-x-8
    "
    role="list"
  >
    {#each formats as format (format)}
      <li class="border-t border-border py-3 font-medium text-ink-darkest">
        {format()}
      </li>
    {/each}
  </ul>
</section>

<section
  class="
    mt-14
    sm:mt-[72px]
  "
>
  <Text
    element="h2"
    size="title-sm"
    weight="bold"
    class="text-center text-ink-base"
  >
    {m.landing_policy_process_heading()}
  </Text>
  <Text size="lg" class="mt-2 mb-8 text-center">
    {m.landing_policy_repeat()}
  </Text>
  <ol
    class="
      grid gap-12
      sm:gap-[72px]
    "
    role="list"
  >
    {#each steps as step, index (step.activity)}
      <li
        class="
          grid items-center gap-6
          lg:gap-12
          {index === 1
          ? 'lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]'
          : 'lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]'}"
      >
        <div class={index === 1 ? "lg:order-2" : undefined}>
          <div class="mb-4">
            {@render conversationBadge(step.activity)}
          </div>
          <Text
            element="h3"
            size="title-sm"
            weight="bold"
            class="mb-2 text-ink-darkest">{step.title()}</Text
          >
          <Text size="lg" class="max-w-124 text-secondary-foreground"
            >{step.description()}</Text
          >
        </div>
        <div
          role="group"
          aria-label={step.mode()}
          class="
            overflow-hidden rounded-2xl border border-border bg-sky-white
            shadow-[0_16px_40px_-16px_#5538ee40]
            {index === 1 ? 'lg:order-1' : ''}"
        >
          <div
            class="
              flex items-center justify-between gap-3 border-b border-border
              px-4 py-3
            "
          >
            <div class="flex gap-1.5" aria-hidden="true">
              <span class="size-2 rounded-full bg-primary-base/25"></span>
              <span class="size-2 rounded-full bg-primary-base/25"></span>
              <span class="size-2 rounded-full bg-primary-base/25"></span>
            </div>
            <span class="text-sm font-semibold text-primary-dark">
              {step.mode()}
            </span>
          </div>
          <div
            class="
              grid min-h-64 content-center gap-4 bg-primary-lightest/40 p-4
              sm:min-h-80 sm:p-8
            "
          >
            {#if index === 0}
              <Text size="lg" weight="bold" class="text-ink-darkest"
                >{m.landing_policy_preview_question()}</Text
              >
              <ul class="grid gap-2.5" role="list">
                {#each proposals as proposal (proposal)}
                  <li
                    class="
                      flex items-center gap-3 rounded-xl border border-border
                      bg-sky-white px-3 py-2.5 text-sm text-ink-darkest
                    "
                  >
                    <span
                      class="
                        icon-[lucide--file-text] size-4 shrink-0
                        text-primary-dark
                      "
                      aria-hidden="true"
                    ></span>
                    {proposal()}
                  </li>
                {/each}
              </ul>
            {:else if index === 1}
              <div class="flex flex-wrap items-center justify-between gap-2">
                <Text size="lg" weight="bold" class="text-ink-darkest">
                  {m.landing_policy_preview_question()}
                </Text>
                <span
                  class="
                    rounded-full bg-primary-lightest px-2.5 py-0.5 text-xs
                    font-semibold text-primary-dark
                  "
                >
                  {m.landing_civic_map_example()}
                </span>
              </div>
              <WatercolorOpinionMap
                idPrefix="policy"
                groups={groups.map((group) => ({
                  ...group,
                  label: group.label(),
                }))}
              />
              <div
                class="
                  rounded-xl border border-primary-base/20 bg-sky-white px-3
                  py-2.5 text-sm text-ink-darkest
                "
              >
                <p>“{m.landing_policy_proposal_data()}”</p>
                <p
                  class="
                    mt-1 flex items-center gap-1.5 text-xs font-semibold
                    text-primary-dark
                  "
                >
                  <span class="icon-[lucide--check] size-3.5" aria-hidden="true"
                  ></span>
                  {m.landing_organizations_map_support()}
                </p>
                <div
                  class="
                    mt-3 grid gap-4
                    sm:grid-cols-2
                  "
                >
                  {#each groups as group (group.label)}
                    <div class="flex flex-col justify-between">
                      <div
                        class="
                          mb-1.5 flex flex-col gap-x-2 text-xs
                          sm:flex-row sm:flex-wrap sm:items-baseline
                          sm:justify-between
                        "
                      >
                        <span class="font-medium">{group.label()}</span>
                        <span class="text-secondary-foreground"
                          >{m.authoring_agree()} · {formatPercent(
                            group.agree / 100,
                          )}</span
                        >
                      </div>
                      <div
                        class="h-1.5 overflow-hidden rounded-full bg-sky-light"
                        aria-hidden="true"
                      >
                        <div
                          class="
                            h-full w-(--agreement) rounded-full
                            {group.dot}
                            opacity-80
                          "
                          style:--agreement={`${group.agree}%`}
                        ></div>
                      </div>
                    </div>
                  {/each}
                </div>
              </div>
            {:else}
              <Text size="lg" weight="bold" class="text-ink-darkest"
                >{m.landing_policy_preview_ranking()}</Text
              >
              <ol
                class="
                  grid list-decimal gap-2.5 ps-6 text-sm
                  marker:font-semibold marker:text-primary-dark
                "
              >
                {#each proposals as proposal (proposal)}
                  <li
                    class="
                      rounded-xl border border-border bg-sky-white px-3 py-2.5
                      text-ink-darkest
                    "
                  >
                    {proposal()}
                  </li>
                {/each}
              </ol>
            {/if}
          </div>
        </div>
      </li>
    {/each}
  </ol>
</section>

<UseCasePrivacy />

<section
  class="
    relative isolate mt-14 overflow-hidden py-12
    sm:mt-[72px] sm:py-16
  "
>
  <div
    class="
      pointer-events-none absolute inset-0 -z-10 overflow-hidden
      mask-[linear-gradient(to_right,transparent,black_12%,black_88%,transparent),linear-gradient(to_bottom,transparent,black_22%,black_52%,transparent)]
      mask-intersect opacity-65 mix-blend-multiply
    "
    aria-hidden="true"
  >
    <enhanced:img
      src="#lib/assets/citizens-illustration.png"
      alt=""
      loading="lazy"
      sizes="(min-width: 1184px) 1120px, 100vw"
      class="
        absolute top-0 right-0 h-auto w-[620px] max-w-none
        sm:inset-x-0 sm:-top-20 sm:w-full
        lg:-top-32
      "
    />
  </div>
  <div class="mx-auto max-w-2xl px-4 text-center">
    <Text size="sm" weight="bold" class="mb-3 text-primary-dark uppercase"
      >{m.landing_policy_upcoming()}</Text
    >
    <Text
      element="h2"
      size="title-md"
      weight="medium"
      class="mb-3 text-ink-darkest">{m.landing_policy_experiments()}</Text
    >
    <Text size="base" class="text-secondary-foreground"
      >{m.landing_policy_case_studies_coming()}</Text
    >
  </div>
</section>

<PlanningSection
  heading={m.landing_policy_planning()}
  description={m.landing_policy_planning_description()}
  primary={{
    href: workshopContactHref,
    label: m.landing_organizations_talk_team(),
  }}
  secondary={{
    href: facilitationSkillHref,
    download: facilitationSkillFilename,
    label: m.landing_organizations_plan_ai(),
  }}
/>
