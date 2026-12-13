<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import {
    createProjectConversationOrderActions,
    orderActivityId,
    type ProjectConversationOrderResponse,
  } from "#lib/api/project-conversation-order.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";

  import ProjectConversationOrderDialog from "./project-conversation-order-dialog.svelte";
  import type { ConversationOrderSnapshot } from "./project-conversation-order-presentation.js";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    projectManagementSlugId,
    userId,
    disabled,
  }: {
    projectManagementSlugId: string;
    userId: string;
    disabled: boolean;
  } = $props();
  const session = getProjectManagementSession();
  let alive = true;
  onDestroy(() => {
    alive = false;
  });
  const actions = createProjectConversationOrderActions({
    cache: useQueryClient(),
    getScope: () => ({
      userId,
      projectManagementSlugId,
      client: session.client,
      locale: getDisplayLocale(),
    }),
    isCurrent: (owner) => alive && session.userId === owner,
    reportSessionError: session.reportSessionError,
  });

  function snapshot(
    data: ProjectConversationOrderResponse | undefined,
  ): ConversationOrderSnapshot | undefined {
    if (!data) return;
    return {
      revision: data.revision,
      sources: data.conversations.map((card) => ({
        title: card.title,
        conversationType: card.conversationType,
        prioritizationMethod: card.prioritizationMethod,
        draft: card.kind === "draft",
        id: orderActivityId(card),
        linkedConversation: card.source && {
          sourceId: orderActivityId(card.source),
        },
      })),
    };
  }
</script>

<ProjectConversationOrderDialog
  dir={getTextDirection()}
  {disabled}
  getCachedOrder={() => snapshot(actions.getCachedOrder())}
  loadOrder={async () => snapshot(await actions.loadOrder())}
  saveOrder={actions.saveOrder}
/>
