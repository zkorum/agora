<script module lang="ts">
  import { defineMeta } from "@storybook/addon-svelte-csf";

  import ContentAuthor from "$ui/agora/content-author.svelte";

  import {
    bylineFixtureTime,
    useBylineFixtureTime,
  } from "../content-author-clock.js";

  const { Story } = defineMeta({
    title: "Agora/Content author",
    component: ContentAuthor,
    beforeEach: useBylineFixtureTime,
  });
</script>

<Story name="Public username" args={{ author: { username: "silver_thyme" } }} />
<Story
  name="Dated author"
  args={{
    author: {
      username: "silver_thyme",
      timestamp: bylineFixtureTime - 120_000,
    },
  }}
/>
<Story name="Label only" args={{ author: { name: "Anonymous participant" } }} />
