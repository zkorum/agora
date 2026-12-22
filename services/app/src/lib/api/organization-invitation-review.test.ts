import { QueryClient } from "@tanstack/svelte-query";
import { expect, it, vi } from "vitest";

import { createApiClient } from "./create-api-client.js";
import {
  organizationInvitationReviewOptions,
  receivedOrganizationInvitationsOptions,
} from "./organization-invitation-review.js";
import { SessionChangedError } from "./session-changed-error.js";

const invitationSlugId = "invitationSlug12345678";
const legacyReference = "8eec3269-53f9-476c-a764-443db9a324f3";
const pending = {
  status: "pending",
  invitationSlugId,
  organizationName: "Neighborhood association",
  role: "manager",
  email: "invited@example.org",
  expiresAt: "2030-01-01T00:00:00.000Z",
};

it("a refreshed recipient list retires closed invitations and cached review emails in other languages", async () => {
  const cache = new QueryClient();
  const invitation = {
    invitationSlugId,
    organizationName: pending.organizationName,
    role: pending.role,
    createdAt: "2026-01-01T00:00:00.000Z",
    expiresAt: pending.expiresAt,
  };
  const session = {
    userId: "recipient",
    reportSessionError: vi.fn(),
    client: createApiClient({
      apiOrigin: new URL("https://api.example.org"),
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json({ invitations: [invitation] }))
        .mockResolvedValueOnce(Response.json(pending))
        .mockResolvedValueOnce(Response.json({ invitations: [] })),
    }),
  };
  const list = receivedOrganizationInvitationsOptions({
    session,
    locale: "en",
  });
  const review = organizationInvitationReviewOptions({
    session,
    invitationReference: legacyReference,
    locale: "en",
  });
  try {
    await expect(cache.query(list)).resolves.toEqual({
      invitations: [invitation],
    });
    await expect(cache.query(review)).resolves.toEqual(pending);
    await cache.query(
      receivedOrganizationInvitationsOptions({ session, locale: "fr" }),
    );
    expect(cache.getQueryData(list.queryKey)).toEqual({ invitations: [] });
    expect(cache.getQueryData(review.queryKey)).toBeUndefined();
  } finally {
    cache.clear();
  }
});

it("discards private invitation details returned after an account switch", async () => {
  const cache = new QueryClient();
  const started = Promise.withResolvers<undefined>();
  const late = Promise.withResolvers<Response>();
  let userId = "recipient";
  const session = {
    get userId() {
      return userId;
    },
    client: createApiClient({
      apiOrigin: new URL("https://api.example.org"),
      fetch: vi
        .fn<typeof fetch>()
        .mockImplementationOnce(() => {
          started.resolve(undefined);
          return late.promise;
        })
        .mockResolvedValueOnce(Response.json({ status: "unavailable" })),
    }),
    reportSessionError: vi.fn(),
  };
  const input = {
    session,
    invitationReference: invitationSlugId,
    locale: "en",
  } satisfies Parameters<typeof organizationInvitationReviewOptions>[0];
  const recipient = organizationInvitationReviewOptions(input);
  try {
    const oldRead = expect(cache.query(recipient)).rejects.toBeInstanceOf(
      SessionChangedError,
    );
    await started.promise;
    userId = "another-account";
    await expect(
      cache.query(organizationInvitationReviewOptions(input)),
    ).resolves.toEqual({ status: "unavailable" });
    late.resolve(Response.json(pending));
    await oldRead;
    expect(cache.getQueryData(recipient.queryKey)).toBeUndefined();
  } finally {
    cache.clear();
  }
});

it.each([
  { deniedReference: invitationSlugId, cachedLegacy: true },
  { deniedReference: legacyReference.toUpperCase(), cachedLegacy: true },
  { deniedReference: legacyReference, cachedLegacy: false },
])(
  "clears cached addresses after $deniedReference denies availability (cached UUID: $cachedLegacy)",
  async ({ deniedReference, cachedLegacy }) => {
    const cache = new QueryClient();
    const fetchReview = vi.fn<typeof fetch>();
    if (cachedLegacy) fetchReview.mockResolvedValueOnce(Response.json(pending));
    fetchReview
      .mockResolvedValueOnce(Response.json(pending))
      .mockResolvedValueOnce(Response.json({ status: "unavailable" }));
    const session = {
      userId: "recipient",
      client: createApiClient({
        apiOrigin: new URL("https://api.example.org"),
        fetch: fetchReview,
      }),
      reportSessionError: vi.fn(),
    };
    const legacy = organizationInvitationReviewOptions({
      session,
      invitationReference: legacyReference,
      locale: "fr",
    });
    const canonical = organizationInvitationReviewOptions({
      session,
      invitationReference: invitationSlugId,
      locale: "fr",
    });
    try {
      if (cachedLegacy)
        await expect(cache.query(legacy)).resolves.toEqual(pending);
      await expect(cache.query(canonical)).resolves.toEqual(pending);
      await expect(
        cache.query(
          organizationInvitationReviewOptions({
            session,
            invitationReference: deniedReference,
            locale: "en",
          }),
        ),
      ).resolves.toEqual({ status: "unavailable" });
      expect(cache.getQueryData(legacy.queryKey)).toBeUndefined();
      expect(cache.getQueryData(canonical.queryKey)).toBeUndefined();
    } finally {
      cache.clear();
    }
  },
);
