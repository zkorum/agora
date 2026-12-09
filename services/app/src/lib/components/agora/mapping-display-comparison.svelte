<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import type { StatementIdentity } from "$logic/agora/statement-identity.js";
  import HelpComparison from "$ui/shared/help-comparison.svelte";
  import HelpComparisonCard from "$ui/shared/help-comparison-card.svelte";

  import type { ParticipationSettings } from "./conversation-settings.js";
  import MappingParticipantPreview from "./mapping-participant-preview.svelte";

  type Display = Extract<ParticipationSettings, { kind: "polis" }>["display"];
  let { dir }: { dir: "ltr" | "rtl" } = $props();

  const displays = ["feed", "deck"] as const satisfies readonly Display[];
  const methods = $derived({
    feed: {
      title: m.draft_preview_feed(),
      description: m.draft_preview_feed_help(),
      icon: "icon-[lucide--rows-3]",
    },
    deck: {
      title: m.draft_preview_deck(),
      description: m.draft_preview_deck_help(),
      icon: "icon-[lucide--panels-top-left]",
    },
  });
  const tabs = $derived(
    displays.map((value) => ({ value, label: methods[value].title })),
  );
  const statements = $derived([
    {
      id: "journeys",
      title: m.mapping_demo_journeys(),
      identity: {
        kind: "submitted",
        participant: { username: "silver_thyme" },
        createdAt: Date.UTC(2026, 4, 2, 8, 15),
      } satisfies StatementIdentity,
    },
    {
      id: "transit",
      title: m.mapping_demo_transit(),
      identity: {
        kind: "submitted",
        participant: { username: "red_pepper" },
        createdAt: Date.UTC(2026, 4, 2, 8, 5),
      } satisfies StatementIdentity,
    },
    {
      id: "schools",
      title: m.mapping_demo_schools(),
      identity: { kind: "seed" } satisfies StatementIdentity,
    },
  ]);
</script>

{#snippet example(display: Display, visible: boolean)}
  {@const method = methods[display]}
  <HelpComparisonCard title={method.title} description={method.description}>
    {#snippet icon()}<span class={[method.icon, "size-5"]}></span>{/snippet}
    <MappingParticipantPreview {statements} {display} paused={!visible} />
  </HelpComparisonCard>
{/snippet}

<HelpComparison
  {dir}
  {tabs}
  initialValue="feed"
  label={m.draft_preview_display()}
  panel={example}
/>
