<script module lang="ts">
  import { defineMeta } from "@storybook/addon-svelte-csf";
  import type { Snippet } from "svelte";

  import type { PublishedSelection } from "#lib/api/linked-draft.js";
  import LinkedConversationPicker from "$components/agora/linked-conversation-picker.svelte";
  import ProjectConversationPicker from "$components/agora/project-conversation-picker.svelte";
  import {
    draftActivityKey,
    type LinkedCatalogSource,
    type LinkedConversationSource,
    type LinkedSourceSelection,
  } from "$logic/agora/linked-conversation.js";
  import Button from "$ui/shared/button.svelte";

  import FixtureState from "../fixture-state.svelte";
  import type { FixtureStateView } from "../view-types.js";

  const sources: LinkedCatalogSource[] = [
    {
      id: "current",
      slugId: "current",
      title: "What could improve the market square?",
      conversationType: "gathering",
      status: "open",
      contributions: [
        { id: "benches", content: "Add benches in the shade." },
        { id: "crossings", content: "Paint safer crossings near the market." },
      ],
    },
    {
      id: draftActivityKey("planned"),
      slugId: "planned",
      title: "Ideas for next year",
      conversationType: "gathering",
      status: "draft",
      contributions: [],
    },
    {
      id: "mapping",
      slugId: "mapping",
      title: "Where do neighbours agree?",
      conversationType: "polis",
      status: "closed",
      contributions: [
        { id: "shade", content: "We need more shade in the market square." },
        { id: "seating", content: "Public seating should be free to use." },
      ],
    },
  ];
  interface Args {
    dir: "ltr" | "rtl";
    empty: boolean;
  }
  const { Story } = defineMeta<
    Snippet<[Args, unknown]>,
    typeof ProjectConversationPicker
  >({
    title: "Agora/Linked activity/New activity chooser",
    component: ProjectConversationPicker,
    args: { dir: "ltr", empty: false },
  });
</script>

{#snippet picker(
  source: LinkedConversationSource,
  targetType: "polis" | "prioritizing",
  onconfirm: (selection: PublishedSelection) => Promise<boolean | undefined>,
  oncancel: () => void,
)}
  <LinkedConversationPicker
    sources={[source]}
    {targetType}
    link={undefined}
    live={{
      analysis:
        source.conversationType === "polis"
          ? {
              voteCounts: new Map([
                ["shade", 24],
                ["seating", 9],
              ]),
              outcomes: {
                approved: {
                  qualified: source.contributions.slice(0, 1),
                  lowerRanked: source.contributions.slice(1),
                },
                rejected: { qualified: [], lowerRanked: [] },
                divisive: { qualified: [], lowerRanked: [] },
              },
            }
          : undefined,
      more: false,
      loading: false,
      loadingMore: false,
      failed: false,
      loadMore: () => Promise.resolve(),
    }}
    mode={{
      kind: "follow-up",
      sourceId: source.id,
      oncancel,
      onconfirm: ({ selectedIds = [] }: LinkedSourceSelection) =>
        onconfirm(
          source.conversationType === "polis"
            ? {
                sourceType: "polis",
                sourceConversationSlugId: source.id,
                selectedOpinions: selectedIds.map((opinionSlugId) => ({
                  opinionSlugId,
                  sourceVersion: `${opinionSlugId}-v1`,
                })),
              }
            : {
                sourceType: "gathering",
                sourceConversationSlugId: source.id,
                selectedResponses: selectedIds.map((responseSlugId) => ({
                  responseSlugId,
                  sourceVersion: `${responseSlugId}-v1`,
                })),
              },
        ),
    }}
  />
{/snippet}

{#snippet template({ dir, empty }: Args)}
  <FixtureState initial={() => true}>
    {#snippet children({ value: open, set }: FixtureStateView<boolean>)}
      <Button
        onclick={() => {
          set(true);
        }}>New activity</Button
      >
      {#if open}
        <ProjectConversationPicker
          direction={dir}
          loadingSources={false}
          sources={empty ? [] : sources}
          bind:open={() => open, set}
          submit={() => Promise.resolve(true)}
          {picker}
          retrySources={undefined}
        />
      {/if}
    {/snippet}
  </FixtureState>
{/snippet}

<Story name="Draft and published sources" {template} />
<Story name="Empty project" args={{ empty: true }} {template} />
<Story
  name="Mobile RTL"
  args={{ dir: "rtl" }}
  globals={{ viewport: { value: "mobile1", isRotated: false } }}
  {template}
/>
