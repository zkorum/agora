<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import ConversationTypeHelp from "$components/shared/conversation-type-help.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  import { facilitationSkillFilename, facilitationSkillHref } from "./links.js";
  import type { ConversationBadgeSnippet } from "./use-case-content.js";

  let {
    conversationBadge,
  }: {
    conversationBadge: ConversationBadgeSnippet;
  } = $props();

  const activities = [
    {
      kind: "gathering",
      heading: m.landing_gathering_heading,
      description: m.landing_gathering_description,
    },
    {
      kind: "polis",
      heading: m.landing_polis_heading,
      description: m.landing_polis_description,
    },
    {
      kind: "prioritizing",
      heading: m.landing_prioritization_heading,
      description: m.landing_prioritization_description,
    },
  ] as const;

  const planningLinks = $derived([
    {
      id: "ai-session-planner",
      title: m.landing_plan_with_ai(),
      description: m.landing_plan_with_ai_hint(),
      href: facilitationSkillHref,
      download: facilitationSkillFilename,
      icon: "icon-[lucide--sparkles]",
      surface: "gradient-secondary border-gradient-border-light-purple",
      accent: "text-primary-dark",
    },
    {
      id: "first-session-guide",
      title: m.landing_first_session_guide(),
      description: m.landing_first_session_guide_hint(),
      href: localizeHref("/resources/facilitation-guide"),
      download: undefined,
      icon: "icon-[lucide--book-open]",
      surface: "border-border bg-sky-white/60",
      accent: "text-foreground",
    },
  ]);
</script>

<section
  id="how-it-works"
  class="
    scroll-mt-24 px-4 py-12 wrap-anywhere
    sm:px-8 sm:py-20
  "
>
  <div class="mx-auto max-w-280">
    <Text element="h2" size="title-sm" weight="bold">
      <GradientText>{m.landing_how_it_works_heading()}</GradientText>
    </Text>
    <Text size="lg" class="mt-2 mb-8 text-secondary-foreground">
      {m.landing_how_it_works_intro()}
    </Text>
    <ul
      class="
        grid list-none gap-6
        md:grid-cols-3
      "
      role="list"
    >
      {#each activities as activity (activity.kind)}
        <li
          class="
            min-w-0 rounded-2xl border border-border p-6
            lg:p-8
          "
        >
          {@render conversationBadge(activity.kind)}
          <Text
            element="h3"
            size="title-sm"
            weight="semibold"
            class="mt-4 mb-2"
          >
            {activity.heading()}
          </Text>
          <Text size="base">{activity.description()}</Text>
        </li>
      {/each}
    </ul>
    <div class="mt-4 text-center">
      <ConversationTypeHelp />
    </div>
    <div
      class="
        mt-6 grid gap-3
        md:grid-cols-2
      "
    >
      {#each planningLinks as link (link.id)}
        <a
          href={link.href}
          download={link.download}
          aria-labelledby={link.id}
          aria-describedby={link.id + "-description"}
          class="
            group flex items-start gap-3 rounded-xl border p-4
            hover:border-primary-light
            focus-visible:outline-2 focus-visible:outline-offset-4
            focus-visible:outline-primary-base
            motion-safe:transition-colors
            {link.surface}
          "
        >
          <span
            class="{link.icon}
              {link.accent}
              mt-0.5 size-5 shrink-0
            "
            aria-hidden="true"
          ></span>
          <div class="min-w-0">
            <span
              id={link.id}
              class="{link.accent}
                block font-semibold
                group-hover:underline
              "
            >
              {link.title}
            </span>
            <span
              id={link.id + "-description"}
              class="mt-1 block text-sm text-secondary-foreground"
            >
              {link.description}
            </span>
          </div>
        </a>
      {/each}
    </div>
  </div>
</section>
