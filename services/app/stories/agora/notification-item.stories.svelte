<script module lang="ts">
  import { defineMeta } from "@storybook/addon-svelte-csf";
  import type { Snippet } from "svelte";

  import type { PostApiV1NotificationInboxResponse } from "#lib/api/generated/types.gen.js";
  import { conversations, opinionTexts, projects } from "#lib/mock-data.js";
  import { presentNotification } from "$components/agora/notification-presentation.js";
  import { getProjectBodyExcerpt } from "$logic/agora/project-rich-text.js";
  import NotificationItem from "$ui/agora/notification-item.svelte";

  import {
    bylineFixtureTime,
    useBylineFixtureTime,
  } from "../content-author-clock.js";
  import FixtureState from "../fixture-state.svelte";
  import type { FixtureStateView } from "../view-types.js";

  type Item = PostApiV1NotificationInboxResponse["notificationList"][number];
  interface Args {
    items: Item[];
    dir?: "ltr" | "rtl";
  }
  const conversation = conversations[1];
  const opinion = {
    type: "new_opinion",
    slugId: "opinion1",
    username: "river",
    routeTarget: {
      type: "opinion",
      conversationSlugId: conversation.id,
      opinionSlugId: "cycling1",
    },
    conversationTitle: conversation.title,
    message: opinionTexts[0],
    createdAt: new Date(bylineFixtureTime - 120_000).toISOString(),
    isRead: false,
  } satisfies Item;
  const failedImport = {
    type: "import_failed",
    slugId: "failure1",
    routeTarget: { type: "import", importSlugId: "import01" },
    failureReason: "timeout",
    createdAt: new Date(bylineFixtureTime - 7_200_000).toISOString(),
    isRead: true,
  } satisfies Item;
  const { Story } = defineMeta<
    Snippet<[Args, unknown]>,
    typeof NotificationItem
  >({
    title: "Agora/Notification item",
    component: NotificationItem,
    beforeEach: useBylineFixtureTime,
    args: { items: [opinion] },
  });
</script>

{#snippet template({ dir, items }: Args)}
  <ol
    {dir}
    class="
      w-full max-w-3xl divide-y divide-sky-lighter overflow-clip rounded-xl
      border border-sky-lighter bg-sky-white
    "
  >
    {#each items as item (item.slugId)}
      {@const pending =
        item.type === "activity_summary" && item.kind === "review"}
      <li>
        <FixtureState initial={() => !pending && !item.isRead}>
          {#snippet children(readState: FixtureStateView<boolean>)}
            <NotificationItem
              {...presentNotification({
                item,
                source: pending
                  ? {
                      slugId: item.slugId,
                      projectSlugId: projects[0].id,
                      projectTitle: projects[0].title,
                      canManage: true,
                    }
                  : undefined,
              })}
              projectTitle={item.type === "import_failed"
                ? undefined
                : projects[0].title}
              excerpt={"message" in item
                ? getProjectBodyExcerpt(item.message)
                : undefined}
              createdAt={item.createdAt}
              {pending}
              unread={readState.value}
              onread={readState.value
                ? () => {
                    readState.set(false);
                  }
                : undefined}
            />
          {/snippet}
        </FixtureState>
      </li>
    {/each}
  </ol>
{/snippet}

<Story name="Unread" {template} />
<Story
  name="Read"
  args={{ items: [{ ...opinion, isRead: true }] }}
  {template}
/>
<Story
  name="Long excerpt"
  args={{ items: [{ ...opinion, message: opinionTexts.join(" ") }] }}
  {template}
/>
<Story
  name="Personal notifications"
  args={{
    items: [
      opinion,
      {
        type: "opinion_vote",
        slugId: "votes001",
        routeTarget: { ...opinion.routeTarget, opinionSlugId: "transit1" },
        conversationTitle: conversation.title,
        message: opinionTexts[1],
        numVotes: 12,
        isSeed: false,
        createdAt: new Date(bylineFixtureTime - 1_800_000).toISOString(),
        isRead: false,
      },
      failedImport,
    ],
  }}
  {template}
/>
<Story name="Failed import" args={{ items: [failedImport] }} {template} />
<Story
  name="Pending review"
  args={{
    items: [
      {
        type: "activity_summary",
        kind: "review",
        slugId: "review01",
        conversationSlugId: conversation.id,
        conversationTitle: conversation.title,
        conversationType: "polis",
        count: 3,
        updatedCount: 0,
        version: "1",
        createdAt: opinion.createdAt,
        isRead: false,
      },
    ],
  }}
  {template}
/>
<Story name="RTL" args={{ dir: "rtl" }} {template} />
