<script module lang="ts">
  import { defineMeta } from "@storybook/addon-svelte-csf";
  import type { Snippet } from "svelte";
  import ProjectConversationPicker from "$components/agora/project-conversation-picker.svelte";
  import type { LinkedConversationSource } from "$logic/agora/linked-conversation.js";
  import Button from "$ui/shared/button.svelte";
  import FixtureState from "../fixture-state.svelte";
  import type { FixtureStateView } from "../view-types.js";

  const sources: LinkedConversationSource[] = [
    {
      id: "current",
      title: "What could improve the market square?",
      conversationType: "gathering",
      status: "open",
      contributions: [
        { id: "benches", content: "Add benches in the shade." },
        { id: "crossings", content: "Paint safer crossings near the market." },
      ],
    },
    {
      id: "planned",
      title: "Ideas for next year",
      conversationType: "gathering",
      status: "draft",
      contributions: [],
    },
    {
      id: "mapping",
      title: "Where do neighbours agree?",
      conversationType: "polis",
      status: "closed",
      contributions: [],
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
          pending={false}
          sources={empty ? [] : sources}
          bind:open={() => open, set}
          oncreate={() => Promise.resolve(true)}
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
