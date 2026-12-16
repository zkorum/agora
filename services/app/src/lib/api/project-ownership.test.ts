import { QueryClient } from "@tanstack/svelte-query";
import { expect, it, vi } from "vitest";

import { createApiClient } from "./create-api-client.js";
import { projectManagementQueryOptions } from "./project-management-query.js";
import {
  clearUnavailableOwnershipGrants,
  incomingProjectOwnershipOptions,
  projectOwnershipOptions,
  reviewProjectOwnershipOptions,
  searchProjectOwnershipOptions,
} from "./project-ownership.js";

it("rejects missing and ambiguous recipients before caching ownership data", async () => {
  const cache = new QueryClient();
  const fetch = vi.fn<typeof globalThis.fetch>();
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch,
  });
  const session = {
    client,
    userId: "facilitator",
    reportSessionError: vi.fn(),
  };
  const sender = {
    organizationSlugId: "senderOrganization000A",
    name: "Sender",
  };
  const invitation = {
    invitationSlugId: "ownerInviteFixture000A",
    sender,
    projectTitle: "Private project",
    createdAt: "2026-03-03T09:00:00.000Z",
    expiresAt: "2026-03-10T09:00:00.000Z",
  };
  const project = projectOwnershipOptions({
    session,
    projectSlugId: "tR4eeOT",
    locale: "en",
  });
  const review = reviewProjectOwnershipOptions({
    session,
    invitationSlugId: invitation.invitationSlugId,
    locale: "en",
    enabled: true,
  });
  try {
    for (const fields of [
      {},
      { recipient: sender, recipientEmail: "example@example.org" },
    ]) {
      fetch.mockResolvedValueOnce(
        Response.json({
          owners: [sender],
          senderSlugIds: [sender.organizationSlugId],
          invitations: [{ ...invitation, ...fields }],
        }),
      );
      await expect(cache.query(project)).rejects.toMatchObject({
        failure: { kind: "invalid-response" },
      });
    }
    for (const fields of [{}, { recipient: sender, organizations: [] }]) {
      fetch.mockResolvedValueOnce(
        Response.json({
          ...invitation,
          status: "pending",
          ...fields,
        }),
      );
      await expect(cache.query(review)).rejects.toMatchObject({
        failure: { kind: "invalid-response" },
      });
    }
  } finally {
    cache.clear();
  }
});

it("keeps denied ownership details out of cached returns without clearing independent recipient access", async () => {
  const cache = new QueryClient();
  const fetch = vi.fn<typeof globalThis.fetch>();
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch,
  });
  const userId = "facilitator";
  const session = { client, userId, reportSessionError: vi.fn() };
  const projectSlugId = "tR4eeOT";
  const sender = {
    organizationSlugId: "rZf4Wsd_NyrS2b6omL-QTw",
    name: "Sender",
  };
  const pending = {
    invitationSlugId: "iR4eeOTjts8T-Yin-MockQ",
    projectTitle: "Private project",
    sender,
    recipient: {
      organizationSlugId: "aR4eeOTjts8T-Yin-MockQ",
      name: "Recipient",
    },
    createdAt: "2026-03-03T09:00:00.000Z",
    expiresAt: "2026-03-10T09:00:00.000Z",
  };
  const project = projectOwnershipOptions({
    session,
    projectSlugId,
    locale: "en",
  });
  const search = searchProjectOwnershipOptions({
    session,
    projectSlugId,
    locale: "fr",
    senderSlugId: sender.organizationSlugId,
    query: "private",
  });
  const review = reviewProjectOwnershipOptions({
    session,
    invitationSlugId: pending.invitationSlugId,
    locale: "en",
    enabled: true,
  });
  const incoming = incomingProjectOwnershipOptions({ session, locale: "fr" });
  try {
    fetch.mockResolvedValueOnce(
      Response.json({
        owners: [sender],
        senderSlugIds: [sender.organizationSlugId],
        invitations: [],
      }),
    );
    await cache.query(project);
    fetch.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(cache.query(project)).rejects.toMatchObject({
      failure: { status: 404 },
    });
    fetch.mockRejectedValue(new TypeError("disconnected"));
    await expect(
      cache.query({ ...project, retry: false }),
    ).rejects.toMatchObject({ failure: { kind: "network" } });
    expect(cache.getQueryData(project.queryKey)).toBeUndefined();

    fetch.mockResolvedValueOnce(
      Response.json([{ ...sender, action: "owner" }]),
    );
    await cache.query(search);
    fetch.mockResolvedValueOnce(Response.json([pending]));
    await cache.query(incoming);
    fetch.mockResolvedValueOnce(
      Response.json({ ...pending, status: "pending" }),
    );
    await cache.query(review);
    const legacy = reviewProjectOwnershipOptions({
      session,
      invitationSlugId: "c26506aa-e301-4374-a38d-3d3157ed2421",
      locale: "fr",
      enabled: true,
    });
    fetch.mockResolvedValueOnce(
      Response.json({ ...pending, status: "pending" }),
    );
    await cache.query(legacy);
    fetch.mockResolvedValueOnce(Response.json({ projects: [] }));
    await cache.query(
      projectManagementQueryOptions({
        client,
        userId,
        locale: "en",
        isCurrentOwner: () => true,
        onError: vi.fn(),
      }),
    );
    expect(cache.getQueryData(search.queryKey)).toBeUndefined();
    expect(cache.getQueryData(review.queryKey)?.status).toBe("pending");
    fetch.mockResolvedValueOnce(Response.json({ status: "unavailable" }));
    await cache.query(review);
    expect(cache.getQueryData(legacy.queryKey)).toEqual({
      status: "unavailable",
    });
    expect(cache.getQueryData(incoming.queryKey)).toEqual([]);

    fetch.mockResolvedValueOnce(
      Response.json({
        status: "accepted",
        invitationSlugId: pending.invitationSlugId,
        projectSlugId,
        targetSlugId: pending.recipient.organizationSlugId,
      }),
    );
    await cache.query(legacy);
    expect(cache.getQueryData(review.queryKey)).toMatchObject({
      status: "accepted",
      targetSlugId: pending.recipient.organizationSlugId,
    });
    clearUnavailableOwnershipGrants({
      cache,
      userId,
      lostAdmin: (slugId) => slugId === pending.recipient.organizationSlugId,
    });
    expect(cache.getQueryData(legacy.queryKey)).toBeUndefined();
    expect(cache.getQueryData(review.queryKey)).toBeUndefined();
  } finally {
    cache.clear();
  }
});
