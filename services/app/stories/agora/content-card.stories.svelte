<script module lang="ts">
  import { defineMeta } from "@storybook/addon-svelte-csf";
  import type { Snippet } from "svelte";

  import { author } from "#lib/mock-data.js";
  import ContentCard from "$ui/agora/content-card.svelte";
  import GatheringAnswerList from "$ui/agora/gathering-answer-list.svelte";
  import ContentAuthor from "$ui/agora/content-author.svelte";
  import type { ContentCardProps } from "$ui/agora/view-types.js";
  import Dialog from "$ui/shared/dialog.svelte";

  import {
    bylineFixtureTime,
    useBylineFixtureTime,
  } from "../content-author-clock.js";
  import FixtureState from "../fixture-state.svelte";
  import type { FixtureStateView } from "../view-types.js";

  type Args = Omit<ContentCardProps, "onread"> & {
    dir?: "ltr" | "rtl";
  };
  const { Story } = defineMeta<Snippet<[Args, unknown]>, typeof ContentCard>({
    title: "Agora/Content card",
    component: ContentCard,
    beforeEach: useBylineFixtureTime,
    args: {
      author: {
        username: author.username,
        timestamp: bylineFixtureTime - 120_000,
      },
      position: { current: 1, total: 1 },
      fields: [
        {
          fieldId: "idea",
          label: "Idea",
          value: "Plant shade trees along everyday walking routes.",
        },
        {
          fieldId: "why",
          label: "Why?",
          value: "Ask residents to identify difficult summer journeys.",
        },
      ],
    },
  });
</script>

{#snippet template({ dir = "ltr", ...args }: Args)}
  <FixtureState initial={() => false}>
    {#snippet children({ value: open, set }: FixtureStateView<boolean>)}
      <div {dir} class="w-full max-w-160">
        <ContentCard
          {...args}
          onread={() => {
            set(true);
          }}
        />
        <Dialog
          bind:open={() => open, set}
          {dir}
          variant="reader"
          title="Read response"
        >
          <div class="grid gap-4">
            <ContentAuthor author={args.author} />
            <GatheringAnswerList fields={args.fields} />
          </div>
        </Dialog>
      </div>
    {/snippet}
  </FixtureState>
{/snippet}

<Story name="Response" {template} />
<Story
  name="Undated seed"
  args={{ author: { name: "Seed response" } }}
  {template}
/>
<Story
  name="Long description"
  args={{
    fields: [
      {
        fieldId: "why",
        label: "Why?",
        value: Array.from(
          { length: 8 },
          () =>
            "Ask residents to identify difficult summer journeys. Prioritize routes to schools and public transport.",
        ).join("\n\n"),
      },
    ],
  }}
  {template}
/>
<Story name="RTL" args={{ dir: "rtl" }} {template} />
