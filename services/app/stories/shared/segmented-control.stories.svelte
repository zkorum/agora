<script module lang="ts">
  import { defineMeta } from "@storybook/sveltekit";
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { projectRoleOptions } from "$components/agora/project-list-options.js";
  import Icon from "$ui/shared/icon.svelte";
  import SegmentedControl from "$ui/shared/segmented-control.svelte";
  import type {
    SegmentedControlItem,
    SegmentedControlProps,
  } from "$ui/shared/view-types.js";

  import FixtureState from "../fixture-state.svelte";
  import type { FixtureStateView } from "../view-types.js";

  type Args = Omit<SegmentedControlProps<string>, "onchange">;

  const { Story } = defineMeta<
    Snippet<[Args, unknown]>,
    typeof SegmentedControl
  >({
    title: "Shared/Segmented control",
    component: SegmentedControl,
    args: {
      label: "Activity status",
      items: [
        { value: "open", label: m.conversation_status_open(), count: 3 },
        { value: "closed", label: m.conversation_status_closed(), count: 0 },
      ],
      value: "open",
    },
  });
</script>

{#snippet layoutIcon(item: SegmentedControlItem)}
  <Icon name={item.value === "grid" ? "grid" : "list"} size={20} />
{/snippet}

{#snippet template(args: Args)}
  <FixtureState initial={() => args.value}>
    {#snippet children({ value: selected, set }: FixtureStateView<string>)}
      <SegmentedControl
        {...args}
        value={selected}
        onchange={set}
        itemContent={args.appearance === "icon" ? layoutIcon : args.itemContent}
      />
    {/snippet}
  </FixtureState>
{/snippet}

<Story name="Pill" {template} />
<Story name="Underline" args={{ appearance: "underline" }} {template} />
<Story
  name="List"
  args={{
    appearance: "list",
    ...projectRoleOptions(),
    value: "managing",
  }}
  {template}
/>
<Story
  name="Icon"
  args={{
    appearance: "icon",
    label: m.collection_layout(),
    items: [
      { value: "grid", label: m.collection_grid() },
      { value: "list", label: m.collection_list() },
    ],
    value: "grid",
  }}
  {template}
/>
<Story name="Disabled" args={{ disabled: true }} {template} />
<Story name="RTL" args={{ rootProps: { dir: "rtl" } }} {template} />
