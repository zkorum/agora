import { QueryClient } from "@tanstack/svelte-query";
import { expect, it, vi } from "vitest";

import { createApiClient } from "./create-api-client.js";
import {
  createProjectConversationOrderActions,
  orderActivityId,
} from "./project-conversation-order.js";
import { projectEmailUpdateKey } from "./project-email-update.js";
import { projectManagementSettingsOptions } from "./project-management-settings.js";
import { projectOwnershipKey } from "./project-ownership.js";

it("an order denial evicts the project's private email and ownership data", async () => {
  const cache = new QueryClient();
  const userId = "facilitator";
  const projectManagementSlugId = "tR4eeOTjts8T-Yin-MockQ";
  const ownership = [
    projectOwnershipKey,
    userId,
    "project",
    projectManagementSlugId,
  ];
  const emails = [projectEmailUpdateKey, userId, projectManagementSlugId];
  const other = [projectEmailUpdateKey, userId, "rZf4Wsd_NyrS2b6omL-QTw"];
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: () => Promise.resolve(new Response(null, { status: 404 })),
  });
  const order = createProjectConversationOrderActions({
    cache,
    getScope: () => ({ userId, projectManagementSlugId, locale: "en", client }),
    isCurrent: (id) => id === userId,
    reportSessionError: vi.fn(),
  });
  try {
    for (const key of [ownership, emails, other])
      cache.setQueryData(key, "private");
    await order.loadOrder();
    expect(cache.getQueryData(ownership)).toBeUndefined();
    expect(cache.getQueryData(emails)).toBeUndefined();
    expect(cache.getQueryData(other)).toBe("private");
  } finally {
    cache.clear();
  }
});

it("a settings denial clears the cached order even when an earlier reorder reply arrives later", async () => {
  const cache = new QueryClient();
  const scope = {
    userId: "facilitator",
    projectManagementSlugId: "tR4eeOTjts8T-Yin-MockQ",
    locale: "en",
  } as const;
  const conversations = [
    {
      kind: "published",
      conversationSlugId: "ordr0001",
      title: "Published",
      conversationType: "polis",
    },
    {
      kind: "draft",
      draftSlugId: "shared_draft_reference",
      title: "Draft",
      conversationType: "polis",
    },
  ] as const;
  const initial = { revision: 1, conversations };
  const saved = { revision: 2, conversations: conversations.toReversed() };
  const late = Promise.withResolvers<Response>();
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: async (request) => {
      const { pathname } = new URL(new Request(request).url);
      if (pathname.endsWith("/conversation-order/read"))
        return Response.json(initial);
      if (pathname.endsWith("/conversation-order/save")) return late.promise;
      return new Response(null, { status: 404 });
    },
  });
  const order = createProjectConversationOrderActions({
    cache,
    getScope: () => ({ ...scope, client }),
    isCurrent: (userId) => scope.userId === userId,
    reportSessionError: vi.fn(),
  });
  const settings = projectManagementSettingsOptions({
    ...scope,
    getUserId: () => scope.userId,
    client,
    onSessionError: vi.fn(),
  });
  try {
    await order.loadOrder();
    expect(order.getCachedOrder()).toEqual(initial);
    const pending = order.saveOrder({
      expectedRevision: initial.revision,
      ids: saved.conversations.map(orderActivityId),
    });
    expect(await cache.query(settings)).toBeNull();
    expect(order.getCachedOrder()).toBeUndefined();
    late.resolve(Response.json(saved));
    expect(await pending).toBe("saved");
    expect(order.getCachedOrder()).toBeUndefined();
  } finally {
    cache.clear();
  }
});
