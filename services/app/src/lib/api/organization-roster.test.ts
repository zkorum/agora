import { QueryClient } from "@tanstack/svelte-query";
import { expect, it, vi } from "vitest";

import { createApiClient } from "./create-api-client.js";
import {
  createOrganizationInvitation,
  organizationMembershipsQueryOptions,
  organizationPendingInvitationsQueryOptions,
  organizationRosterQueryOptions,
} from "./organization-roster.js";

it("keeps localized names but removes withdrawn roles and public links from every cached language", async () => {
  const cache = new QueryClient();
  const organizationSlugId = "test-organization-slug";
  const organizationHandle = "river_council";
  const scope = {
    getUserId: () => "member",
    onSessionError: vi.fn(),
    client: createApiClient({
      apiOrigin: new URL("https://api.example"),
      fetch: (request) => {
        if (!(request instanceof Request)) throw new Error("Missing request");
        const english = request.headers.get("Accept-Language") === "en";
        return Promise.resolve(
          Response.json({
            organizations: [
              {
                organizationSlugId,
                organizationHandle,
                name: english ? "Council" : "Conseil",
                role: english ? "admin" : "moderator",
                publicProfile: english ? { organizationHandle } : undefined,
              },
            ],
          }),
        );
      },
    }),
  };
  const english = organizationMembershipsQueryOptions({
    ...scope,
    locale: "en",
  });
  const french = organizationMembershipsQueryOptions({
    ...scope,
    locale: "fr",
  });
  try {
    await cache.query(english);
    await cache.query(french);
    expect(cache.getQueryData(french.queryKey)?.organizations[0].name).toBe(
      "Conseil",
    );
    expect(cache.getQueryData(english.queryKey)?.organizations).toEqual([
      {
        organizationSlugId,
        organizationHandle,
        name: "Council",
        role: "moderator",
      },
    ]);
  } finally {
    cache.clear();
  }
});

it("returns the typed invitation rejection without exposing the response body", async () => {
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: () =>
      Promise.resolve(Response.json({ status: "disposable" }, { status: 422 })),
  });
  await expect(
    createOrganizationInvitation({
      client,
      body: {
        organizationSlugId: "test-organization-slug",
        email: "disposable@example.org",
        role: "moderator",
      },
      signal: new AbortController().signal,
    }),
  ).resolves.toEqual({ kind: "rejected", status: "disposable" });
});

it("keeps the readable roster but drops admin controls and addresses when My Organizations confirms a demotion", async () => {
  const cache = new QueryClient();
  const organizationSlugId = "test-organization-slug";
  const late = Promise.withResolvers<Response>();
  const started = Promise.withResolvers<undefined>();
  const previous = {
    name: "Town council",
    organizationSlugId,
    viewerRole: "admin",
    members: [
      {
        username: "alex",
        role: "admin",
        isViewer: true,
        edit: {
          organizationMembershipSlugId: "test-membership-id-001",
          canChangeRole: true,
        },
      },
    ],
  };
  const scope = {
    organizationSlugId,
    client: createApiClient({
      apiOrigin: new URL("https://api.example"),
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json(previous))
        .mockResolvedValueOnce(
          Response.json({
            invitations: [
              {
                invitationSlugId: "test-invitation-id-001",
                email: "private@example.org",
                role: "manager",
                expiresAt: "2030-01-01T00:00:00.000Z",
              },
            ],
          }),
        )
        .mockImplementationOnce(() => {
          started.resolve(undefined);
          return late.promise;
        })
        .mockResolvedValueOnce(
          Response.json({
            organizations: [
              { organizationSlugId, name: "Town council", role: "moderator" },
            ],
          }),
        ),
    }),
    getUserId: () => "account",
    onSessionError: vi.fn(),
  };
  const roster = organizationRosterQueryOptions(scope);
  const pending = organizationPendingInvitationsQueryOptions(scope);
  try {
    await cache.query(roster);
    await cache.query(pending);
    const oldRead = Promise.allSettled([
      cache.query({ ...roster, staleTime: 0 }),
    ]);
    await started.promise;
    await cache.query(organizationMembershipsQueryOptions(scope));
    late.resolve(Response.json(previous));
    await oldRead;
    expect(cache.getQueryData(roster.queryKey)).toEqual({
      name: "Town council",
      organizationSlugId,
      viewerRole: "moderator",
      members: [{ username: "alex", role: "moderator", isViewer: true }],
    });
    expect(cache.getQueryData(pending.queryKey)).toBeUndefined();
  } finally {
    cache.clear();
  }
});
