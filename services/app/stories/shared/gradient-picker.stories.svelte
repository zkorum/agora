<script module lang="ts">
  import { defineMeta } from "@storybook/addon-svelte-csf";
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import {
    type ProjectBannerGradient,
    projectBannerGradients,
  } from "$ui/agora/project-banner.js";
  import GradientPicker from "$ui/shared/gradient-picker.svelte";

  import FixtureState from "../fixture-state.svelte";
  import type { FixtureStateView } from "../view-types.js";

  type Selection = ProjectBannerGradient | "automatic" | undefined;
  interface Args {
    value?: Selection;
    disabled?: boolean;
    narrow?: boolean;
    dir?: "ltr" | "rtl";
  }
  const { Story } = defineMeta<Snippet<[Args, unknown]>, typeof GradientPicker>(
    {
      title: "Shared/Gradient picker",
      component: GradientPicker,
    },
  );
</script>

{#snippet template({ value, disabled, narrow, dir }: Args)}
  <FixtureState initial={() => value}>
    {#snippet children({ value: selected, set }: FixtureStateView<Selection>)}
      <div {dir} class={narrow ? "max-w-64" : "max-w-lg"}>
        <GradientPicker
          label={m.project_banner_gradient()}
          items={projectBannerGradients()}
          automatic={{
            value: "automatic",
            label: m.project_banner_automatic(),
          }}
          value={selected}
          {disabled}
          onValueChange={set}
        />
      </div>
    {/snippet}
  </FixtureState>
{/snippet}

<Story name="Automatic" args={{ value: "automatic" }} {template} />
<Story name="Selected" args={{ value: "mint" }} {template} />
<Story name="No selection" {template} />
<Story name="Disabled" args={{ value: "lilac", disabled: true }} {template} />
<Story name="Narrow" args={{ value: "peach", narrow: true }} {template} />
<Story name="RTL" args={{ value: "rose", dir: "rtl" }} {template} />
