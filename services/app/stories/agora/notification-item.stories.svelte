<script module lang="ts">
  import { defineMeta } from "@storybook/addon-svelte-csf";
  import type { Snippet } from "svelte";

  import { opinionTexts } from "#lib/mock-data.js";
  import * as m from "#lib/paraglide/messages.js";
  import NotificationItem from "$ui/agora/notification-item.svelte";
  import type { NotificationItemProps } from "$ui/agora/view-types.js";

  import {
    bylineFixtureTime,
    useBylineFixtureTime,
  } from "../content-author-clock.js";

  type Args = NotificationItemProps & { dir?: "ltr" | "rtl" };
  const { Story } = defineMeta<
    Snippet<[Args, unknown]>,
    typeof NotificationItem
  >({
    title: "Agora/Notification item",
    component: NotificationItem,
    beforeEach: useBylineFixtureTime,
    args: {
      title: m.notification_new_opinion({ username: "river" }),
      leading: { username: "river" },
      excerpt: opinionTexts[0],
      createdAt: new Date(bylineFixtureTime - 120_000).toISOString(),
      unread: true,
    },
  });
</script>

{#snippet template({ dir = "ltr", ...args }: Args)}
  <div {dir} class="w-full max-w-3xl"><NotificationItem {...args} /></div>
{/snippet}

<Story name="Unread" {template} />
<Story name="Read" args={{ unread: false }} {template} />
<Story
  name="Long excerpt"
  args={{ excerpt: opinionTexts.join(" ") }}
  {template}
/>
<Story
  name="Failed import"
  args={{
    title: m.notification_import_failed(),
    leading: "bell",
    detail: m.notification_timeout(),
    unread: false,
    excerpt: undefined,
  }}
  {template}
/>
<Story name="RTL" args={{ dir: "rtl" }} {template} />
