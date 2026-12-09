<script module lang="ts">
  import { defineMeta } from "@storybook/addon-svelte-csf";
  import type { Snippet } from "svelte";
  import LinkedConversationPicker from "$components/agora/linked-conversation-picker.svelte";
  import {
    facilitatorLinkedNextOptions,
    selectLinkedConversation,
    type LinkedConversationSource,
    type LinkedSourceSelection,
  } from "$logic/agora/linked-conversation.js";
  import LinkedConversationNext from "$ui/agora/linked-conversation-next.svelte";
  import type { LinkedConversationPickerOpening } from "$ui/agora/view-types.js";
  import ProjectConversationCard from "$ui/agora/project-conversation-card.svelte";
  import FixtureState from "../fixture-state.svelte";
  import type { FixtureStateView } from "../view-types.js";

  const gathering = {
    id: "ideas",
    title: "Share your idea for a greener Riverside",
    description: "What would make your neighbourhood a greener place to live?",
    conversationType: "gathering",
    status: "closed",
    contributions: [
      {
        id: "shade",
        content:
          "<p><strong>Idea</strong></p><p>Plant shade trees along the school route.</p>",
      },
      {
        id: "crossings",
        content:
          "<p><strong>Idea</strong></p><p>Make crossings safer near schools.</p>",
      },
    ],
  } satisfies LinkedConversationSource;
  const mapping: LinkedConversationSource = {
    id: "mapping",
    title: "Where do we agree on a greener neighbourhood?",
    conversationType: "polis",
    status: "open",
    contributions: [
      {
        id: "shade",
        content: "We should prioritise shade trees along school routes.",
      },
    ],
  };
  const linkedMapping = {
    ...mapping,
    linkedConversation: selectLinkedConversation({
      source: gathering,
      targetType: "polis",
    }),
    linkedSourceAtPublish: gathering,
  };
  const prioritizing: LinkedConversationSource = {
    id: "priorities",
    title: "Which improvements should come first?",
    conversationType: "prioritizing",
    prioritizationMethod: "pairwise",
    status: "closed",
    contributions: [],
    linkedConversation: selectLinkedConversation({
      source: gathering,
      targetType: "prioritizing",
    }),
    linkedSourceAtPublish: gathering,
  };

  const scenarios = {
    gathering,
    mapping,
    linkedMapping,
    prioritizing,
    matchingTitles: { ...linkedMapping, title: gathering.title },
    untitledDraft: {
      ...linkedMapping,
      title: "",
      status: "draft",
      linkedSourceAtPublish: undefined,
    },
  } satisfies Record<string, LinkedConversationSource>;
  interface Preview {
    drafts: LinkedConversationSource[];
    dismissedIds: string[];
    opening?: LinkedConversationPickerOpening;
  }
  interface Args {
    scenario: keyof typeof scenarios;
    dir: "ltr" | "rtl";
    sourceUnavailable?: boolean;
  }
  function scenarioSources({
    scenario,
    sourceUnavailable,
  }: Args): LinkedConversationSource[] {
    const activity = scenarios[scenario];
    return activity.id === gathering.id || sourceUnavailable
      ? [activity]
      : [gathering, activity];
  }
  const { Story } = defineMeta<
    Snippet<[Args, unknown]>,
    typeof ProjectConversationCard
  >({
    title: "Agora/Linked activity/Project card",
    component: ProjectConversationCard,
    args: { scenario: "gathering", dir: "ltr" },
  });
</script>

{#snippet template(args: Args)}
  {@const sources = scenarioSources(args)}
  <div class="mx-auto grid max-w-220 gap-4">
    <FixtureState initial={(): Preview => ({ drafts: [], dismissedIds: [] })}>
      {#snippet children({ value, set }: FixtureStateView<Preview>)}
        {@const activities = [...sources, ...value.drafts]}
        {#each activities as activity (activity.id)}
          {@const source = activities.find(
            (row) => row.id === activity.linkedConversation?.sourceId,
          )}
          {@const snapshot = activity.linkedSourceAtPublish}
          {@const creditedSource =
            snapshot && snapshot.id === activity.linkedConversation?.sourceId
              ? snapshot
              : source}
          <div id={activity.id}>
            <ProjectConversationCard
              conversation={activity}
              dir={args.dir}
              credit={activity.linkedConversation
                ? {
                    source:
                      creditedSource &&
                      creditedSource.conversationType !== "prioritizing"
                        ? {
                            title: creditedSource.title,
                            description: creditedSource.description,
                            conversationType: creditedSource.conversationType,
                            href: source && `#${source.id}`,
                          }
                        : undefined,
                  }
                : undefined}
              href={`#${activity.id}`}
            >
              {#snippet next()}
                {#if !value.dismissedIds.includes(activity.id)}
                  <LinkedConversationNext
                    suggestions={facilitatorLinkedNextOptions({
                      sources: activities,
                      anchorId: activity.id,
                      context: "project",
                    })}
                    disabled={false}
                    ondismiss={() => {
                      set({
                        ...value,
                        dismissedIds: [...value.dismissedIds, activity.id],
                      });
                    }}
                    oncreate={(opening: LinkedConversationPickerOpening) => {
                      set({ ...value, opening });
                    }}
                  />
                {/if}
              {/snippet}
            </ProjectConversationCard>
          </div>
        {/each}
        {#if value.opening}
          {@const opening = value.opening}
          <LinkedConversationPicker
            sources={activities}
            targetType={opening.option.targetType}
            link={undefined}
            mode={{
              kind: "follow-up",
              sourceId: opening.option.sourceId,
              oncancel: () => {
                set({ ...value, opening: undefined });
                opening.opener.focus({ preventScroll: true });
              },
              onconfirm: (selection: LinkedSourceSelection) => {
                const source = activities.find(
                  (row) => row.id === selection.sourceId,
                );
                if (!source) return false;
                const number = String(value.drafts.length + 1);
                set({
                  ...value,
                  opening: undefined,
                  drafts: [
                    ...value.drafts,
                    {
                      id: `draft-${number}`,
                      title: `Follow-up ${number}`,
                      status: "draft",
                      conversationType: opening.option.targetType,
                      contributions: [],
                      linkedConversation: selectLinkedConversation({
                        source,
                        targetType: opening.option.targetType,
                        selection:
                          selection.selectedIds === undefined
                            ? "all"
                            : "specific",
                        selectedIds: selection.selectedIds,
                        seenResponseIds: selection.seenResponseIds,
                        mappingOutputLanguageCode:
                          selection.mappingOutputLanguageCode,
                      }),
                    },
                  ],
                });
                return true;
              },
            }}
          />
        {/if}
      {/snippet}
    </FixtureState>
  </div>
{/snippet}

<Story name="Two next activities" {template} />
<Story name="One next activity" args={{ scenario: "mapping" }} {template} />
<Story
  name="Amend the original Gathering after Mapping"
  args={{ scenario: "linkedMapping" }}
  {template}
/>
<Story
  name="Amend the original Gathering after Prioritizing"
  args={{ scenario: "prioritizing" }}
  {template}
/>
<Story
  name="Source and follow-up share a title"
  args={{ scenario: "matchingTitles" }}
  {template}
/>
<Story
  name="Untitled follow-up"
  args={{ scenario: "untitledDraft" }}
  {template}
/>
<Story
  name="Unavailable source without a snapshot"
  args={{ scenario: "untitledDraft", sourceUnavailable: true }}
  {template}
/>
<Story
  name="Credit after the source becomes unavailable"
  args={{ scenario: "linkedMapping", sourceUnavailable: true }}
  {template}
/>
<Story
  name="Mobile RTL"
  args={{ scenario: "linkedMapping", dir: "rtl" }}
  globals={{ viewport: { value: "mobile1", isRotated: false } }}
  {template}
/>
