<script module lang="ts">
  import { defineMeta } from "@storybook/addon-svelte-csf";
  import type { ComponentProps } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import EmptyState from "$ui/shared/empty-state.svelte";

  type Args = ComponentProps<typeof EmptyState> & {
    withAction?: boolean;
    dir?: "ltr" | "rtl";
  };

  const { Story } = defineMeta({
    title: "Shared/Empty state",
    component: EmptyState,
    render: template,
    args: {
      title: "No projects found",
      description: "Try another search, or create a new project.",
    },
  });
</script>

{#snippet template({ withAction = false, dir = "ltr", ...args }: Args)}
  <div {dir} class="w-full max-w-160">
    {#snippet action()}<Button variant="neutral" size="control" disabled
        >Create project</Button
      >{/snippet}
    <EmptyState {...args} actions={withAction ? action : undefined} />
  </div>
{/snippet}

<Story name="No results" />
<Story name="With action" args={{ withAction: true }} />
<Story
  name="No activities"
  args={{
    title: "No activities yet",
    description: "Invite people to share ideas and decide what comes next.",
    icon: "message",
  }}
/>
<Story
  name="Completion"
  args={{
    variant: "completion",
    title: m.mapping_preview_complete(),
    description: m.mapping_preview_thanks(),
  }}
/>
<Story name="RTL" args={{ dir: "rtl" }} />
