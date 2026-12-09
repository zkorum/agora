<script module lang="ts">
  import { defineMeta } from "@storybook/addon-svelte-csf";
  import type { Snippet } from "svelte";
  import {
    gatheringFormat,
    opinionTexts,
    qvAllocations,
  } from "#lib/mock-data.js";
  import LinkedConversationPicker from "$components/agora/linked-conversation-picker.svelte";
  import {
    selectLinkedConversation,
    type LinkedConversation,
    type LinkedConversationSource,
    type LinkedConversationType,
  } from "$logic/agora/linked-conversation.js";
  import { prioritizationItemText } from "$logic/agora/prioritization-item.js";
  import FixtureState from "../fixture-state.svelte";
  import type { FixtureStateView } from "../view-types.js";

  const gathering = {
    id: "riverside-gathering",
    title: "Ideas for greener streets",
    conversationType: "gathering",
    status: "open",
    allowNewResponses: true,
    responseFormat: gatheringFormat,
    contributions: qvAllocations.map(({ id, content }) => {
      const [title, ...body] = prioritizationItemText(content).split(/\n+/);
      return {
        id,
        content,
        answers: [
          { fieldId: gatheringFormat[0].fieldId, value: title },
          { fieldId: gatheringFormat[1].fieldId, value: body.join("\n") },
        ],
      };
    }),
  } satisfies LinkedConversationSource;
  const sources: LinkedConversationSource[] = [
    gathering,
    {
      id: "riverside-mapping",
      title: "Where do we agree?",
      conversationType: "polis",
      status: "closed",
      contributions: opinionTexts.map((content, index) => ({
        id: `opinion-${String(index)}`,
        content,
      })),
    },
  ];
  interface Args {
    targetType: LinkedConversationType;
    preselected?: boolean;
    missingInput?: boolean;
    newResponse?: boolean;
    published?: boolean;
  }
  const { Story } = defineMeta<
    Snippet<[Args, unknown]>,
    typeof LinkedConversationPicker
  >({
    title: "Agora/Linked activity",
    component: LinkedConversationPicker,
    args: { targetType: "gathering" },
    parameters: {
      docs: {
        description: {
          component:
            "Choose a source activity, search and preview its contributions, then apply a selection. Each fixture keeps changes locally, without API calls.",
        },
      },
    },
  });
</script>

{#snippet template({
  targetType,
  preselected,
  missingInput,
  newResponse,
  published,
}: Args)}
  {@const initialSource = newResponse
    ? { ...gathering, contributions: gathering.contributions.slice(0, -1) }
    : gathering}
  <FixtureState
    initial={(): LinkedConversation | undefined =>
      preselected
        ? selectLinkedConversation({
            source: initialSource,
            targetType,
            ...(targetType === "polis"
              ? {
                  selection: "specific",
                  selectedIds: initialSource.contributions.map((row) => row.id),
                  now: 0,
                }
              : {}),
          })
        : undefined}
  >
    {#snippet children({
      value,
      set,
    }: FixtureStateView<LinkedConversation | undefined>)}
      <div class="mx-auto max-w-3xl"
        ><LinkedConversationPicker
          sources={missingInput
            ? sources.map((source) =>
                source.id === gathering.id
                  ? { ...source, contributions: source.contributions.slice(1) }
                  : source,
              )
            : sources}
          {targetType}
          link={value}
          mode={published
            ? {
                kind: "published",
                targetTitle: "Next steps for greener streets",
                credit: { source: gathering },
              }
            : {
                kind: "draft",
                onchange: (link: LinkedConversation | undefined) => {
                  set(link);
                  return true;
                },
              }}
        /></div
      >
    {/snippet}
  </FixtureState>
{/snippet}

<Story name="Select responses to amend" {template} />
<Story
  name="Responses to amend"
  args={{ targetType: "gathering", preselected: true }}
  {template}
/>
<Story
  name="Select responses for Mapping seed statements"
  args={{ targetType: "polis", preselected: true }}
  {template}
/>
<Story
  name="New Gathering response after generation"
  args={{ targetType: "polis", preselected: true, newResponse: true }}
  {template}
/>
<Story
  name="Recover missing Mapping inputs"
  args={{ targetType: "polis", preselected: true, missingInput: true }}
  {template}
/>
<Story
  name="Preview the source for prioritizing"
  args={{ targetType: "prioritizing", preselected: true }}
  {template}
/>
<Story
  name="Preview a published activity’s linked source"
  args={{ targetType: "polis", preselected: true, published: true }}
  {template}
/>
