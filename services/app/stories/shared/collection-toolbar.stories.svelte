<script module lang="ts">
  import { defineMeta } from "@storybook/sveltekit";

  import CollectionToolbarFixture from "./collection-toolbar-fixture.svelte";

  const { Story } = defineMeta({
    title: "Shared/Collection toolbar",
    component: CollectionToolbarFixture,
    args: {
      layout: "grid",
      query: "",
      role: "all",
      visibility: "all",
      criteria: "both",
    },
  });
</script>

<Story name="Grid" />
<Story name="List with search" args={{ layout: "list", query: "Riverside" }} />
<Story
  name="Active filters"
  args={{ role: "managing", visibility: "listed" }}
/>
<Story name="Single criterion" args={{ criteria: "role" }} />
<Story name="No filters" args={{ criteria: "none" }} />
<Story name="RTL" args={{ dir: "rtl", role: "moderating" }} />
