<script module lang="ts">
  import { defineMeta } from "@storybook/sveltekit";
  import type { Snippet } from "svelte";

  import { prioritizationItemTexts } from "#lib/mock-data.js";
  import ChoiceGroup from "$ui/agora/choice-group.svelte";
  import type { ChoiceGroupProps } from "$ui/agora/view-types.js";

  import FixtureState from "../fixture-state.svelte";
  import type { FixtureStateView } from "../view-types.js";

  type Args = Pick<
    ChoiceGroupProps,
    "label" | "items" | "selected" | "disabled"
  > & {
    dir?: "ltr" | "rtl";
  };
  const walking = {
    value: "walking",
    content: prioritizationItemTexts[0],
    label: "Choose this statement",
  };
  const transit = {
    value: "transit",
    content: prioritizationItemTexts[1],
    label: "Choose this statement",
  };
  const longItems = [
    {
      ...walking,
      content:
        "<p>We should improve everyday walking routes with <strong>safer crossings</strong>, accessible pavements and places to rest. Residents should be involved in choosing the first routes to improve.</p>".repeat(
          8,
        ),
    },
    transit,
  ];

  const { Story } = defineMeta<Snippet<[Args, unknown]>, typeof ChoiceGroup>({
    title: "Agora/Choice card",
    component: ChoiceGroup,
    args: {
      label: "Prioritise a statement",
      items: [walking, transit],
      selected: undefined,
    },
    argTypes: {
      selected: {
        control: "select",
        options: [undefined, walking.value, transit.value],
      },
    },
  });
</script>

{#snippet template({ dir = "ltr", selected: initialSelection, ...args }: Args)}
  <FixtureState initial={() => initialSelection}>
    {#snippet children({
      value: selected,
      set,
    }: FixtureStateView<string | undefined>)}
      <div {dir} class="max-w-200">
        <ChoiceGroup {...args} {selected} onselect={set} />
      </div>
    {/snippet}
  </FixtureState>
{/snippet}

<Story name="Unselected" {template} />
<Story name="Selected" args={{ selected: walking.value }} {template} />
<Story name="Disabled" args={{ disabled: true }} {template} />
<Story name="Long statement" args={{ items: longItems }} {template} />
<Story
  name="Disabled long statement"
  args={{ items: longItems, disabled: true }}
  {template}
/>
<Story name="RTL" args={{ dir: "rtl" }} {template} />
