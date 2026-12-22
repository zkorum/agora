import { QueryClient, QueryObserver } from "@tanstack/svelte-query";
import { expect, it, vi } from "vitest";

import type { Locale } from "#lib/paraglide/runtime.js";

import { createApiClient } from "./create-api-client.js";
import { managementConversationMethodOptions } from "./management-conversation-method.js";
import { projectBannerOptions } from "./project-banner.js";
import { projectEmailWorkspaceOptions } from "./project-email-update.js";
import { projectManagementNavigationOptions } from "./project-management-navigation.js";
import {
  type ManagedProject,
  projectManagementQueryOptions,
} from "./project-management-query.js";
import { SessionChangedError } from "./session-changed-error.js";

it("discards a late signed navigation response after an account switch", async () => {
  const cache = new QueryClient();
  const pending = Promise.withResolvers<Response>();
  const started = Promise.withResolvers<undefined>();
  let userId = "manager";
  const navigation = () =>
    projectManagementNavigationOptions({
      client: createApiClient({
        apiOrigin: new URL("https://api.example"),
        fetch: async () => {
          started.resolve(undefined);
          return await pending.promise;
        },
      }),
      projectSlugId: "tR4eeOT",
      locale: "en",
      getUserId: () => userId,
      onSessionError: vi.fn(),
    });
  try {
    const first = navigation();
    const read = cache.query(first);
    await started.promise;
    userId = "moderator";
    pending.resolve(
      Response.json({
        access: "managing",
        title: "Budget",
        conversations: [],
      }),
    );
    await expect(read).rejects.toBeInstanceOf(SessionChangedError);
    expect(cache.getQueryData(first.queryKey)).toBeUndefined();
    expect(cache.getQueryData(navigation().queryKey)).toBeUndefined();
  } finally {
    cache.clear();
  }
});

it("a navigation denial supersedes an older first project list read", async () => {
  const cache = new QueryClient();
  const started = Promise.withResolvers<undefined>();
  const late = Promise.withResolvers<Response>();
  const userId = "member";
  const projectSlugId = "tR4eeOT";
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: vi
      .fn<typeof fetch>()
      .mockImplementationOnce(() => {
        started.resolve(undefined);
        return late.promise;
      })
      .mockResolvedValueOnce(new Response(null, { status: 403 })),
  });
  const list = projectManagementQueryOptions({
    client,
    locale: "en",
    userId,
    isCurrentOwner: () => true,
    onError: vi.fn(),
  });
  try {
    const pending = Promise.allSettled([cache.query(list)]);
    await started.promise;
    const navigation = projectManagementNavigationOptions({
      client,
      projectSlugId,
      locale: "en",
      getUserId: () => userId,
      onSessionError: vi.fn(),
    });
    expect(await cache.query(navigation)).toBeNull();
    late.resolve(
      Response.json({
        projects: [
          {
            projectSlugId,
            title: "Budget",
            directoryVisibility: "unlisted",
            managingOrganizationNames: ["Town"],
            access: "managing",
            managementOrganizationSlugIds: ["test-organization-slug"],
            conversationCount: 0,
          },
        ],
      }),
    );
    await pending;
    expect(cache.getQueryData(list.queryKey)).toBeUndefined();
    expect(cache.getQueryData(navigation.queryKey)).toBeNull();
  } finally {
    cache.clear();
  }
});

it("a downgrade removes draft navigation even when an older manager read resolves late", async () => {
  const cache = new QueryClient();
  const projectSlugId = "tR4eeOT";
  const userId = "member";
  const started = Promise.withResolvers<undefined>();
  const late = Promise.withResolvers<Response>();
  const management = {
    title: "Budget",
    access: "managing",
    conversations: [
      {
        draftSlugId: "priv_01",
        title: "Private",
        status: "draft",
        conversationType: "polis",
      },
    ],
  };
  const restricted = {
    title: "Budget",
    access: "moderating",
    conversations: [],
  };
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(management))
      .mockImplementationOnce(() => {
        started.resolve(undefined);
        return late.promise;
      })
      .mockResolvedValueOnce(
        Response.json({
          projects: [
            {
              projectSlugId,
              access: "moderating",
              title: "Budget",
              directoryVisibility: "unlisted",
              managingOrganizationNames: ["Town"],
              managementOrganizationSlugIds: [],
              conversationCount: 0,
            },
          ],
        }),
      )
      .mockResolvedValueOnce(Response.json(restricted)),
  });
  const options = projectManagementNavigationOptions({
    client,
    projectSlugId,
    locale: "en",
    getUserId: () => userId,
    onSessionError: vi.fn(),
  });
  try {
    expect(await cache.query(options)).toEqual(management);
    const pending = Promise.allSettled([cache.query(options)]);
    await started.promise;
    await cache.query(
      projectManagementQueryOptions({
        client,
        locale: "fr",
        userId,
        isCurrentOwner: () => true,
        onError: vi.fn(),
      }),
    );
    late.resolve(Response.json(management));
    await pending;
    expect(cache.getQueryData(options.queryKey)).toBeUndefined();
    expect(await cache.query(options)).toEqual(restricted);
  } finally {
    cache.clear();
  }
});

it.each([
  { section: "moderation", access: "moderating", expected: "polis" },
  { section: "setup", access: "moderating", expected: "unavailable" },
  { section: "moderation", access: "none", expected: "unavailable" },
] as const)(
  "a pending $section bookmark respects $access access after switching languages",
  async ({ section, access, expected }) => {
    const cache = new QueryClient();
    const userId = "member";
    const project: ManagedProject = {
      projectSlugId: "tR4eeOT",
      title: "Budget",
      directoryVisibility: "unlisted",
      access: "managing",
      managingOrganizationNames: ["Town"],
      managementOrganizationSlugIds: ["test-organization-slug"],
      conversationCount: 1,
    };
    // A separate owner keeps the other project in both localized lists.
    const other: ManagedProject = {
      ...project,
      projectSlugId: "rZf4Wsd",
      title: "Parks",
      managingOrganizationNames: ["Parks board"],
      managementOrganizationSlugIds: ["park-organization-slug"],
    };
    const moderated: ManagedProject = {
      ...project,
      access: "moderating",
      managementOrganizationSlugIds: [],
      moderationOrganizationSlugIds: project.managementOrganizationSlugIds,
    };
    const started = Promise.withResolvers<undefined>();
    const late = Promise.withResolvers<Response>();
    const client = createApiClient({
      apiOrigin: new URL("https://api.example"),
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json({ projects: [project, other] }))
        .mockImplementationOnce(() => {
          started.resolve(undefined);
          return late.promise;
        })
        .mockResolvedValueOnce(
          Response.json({
            projects: access === "moderating" ? [moderated, other] : [other],
          }),
        ),
    });
    const list = (locale: Locale) =>
      projectManagementQueryOptions({
        client,
        userId,
        locale,
        isCurrentOwner: () => true,
        onError: vi.fn(),
      });
    try {
      await cache.query(list("en"));
      const read = cache.query(
        managementConversationMethodOptions({
          client,
          getUserId: () => userId,
          onSessionError: vi.fn(),
          body: { conversationSlugId: "budget01", section },
        }),
      );
      await started.promise;
      await cache.query(list("fr"));
      late.resolve(
        Response.json({
          method: "polis",
          projectSlugId: project.projectSlugId,
        }),
      );
      expect(await read).toBe(expected);
    } finally {
      cache.clear();
    }
  },
);

it("removing a project from the authorized list also discards a late banner read", async () => {
  const cache = new QueryClient();
  const started = Promise.withResolvers<undefined>();
  const pending = Promise.withResolvers<Response>();
  const saved = {
    revision: "a".repeat(64),
    uploadsEnabled: true,
    automaticGradient: "sky",
  };
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(saved))
      .mockImplementationOnce(() => {
        started.resolve(undefined);
        return pending.promise;
      })
      .mockResolvedValueOnce(Response.json({ projects: [] })),
  });
  const userId = "facilitator";
  const banner = projectBannerOptions({
    client,
    userId,
    projectSlugId: "tR4eeOT",
    refetchOnReconnect: true,
    verifyScope: (signal) => {
      signal.throwIfAborted();
    },
    onError: vi.fn(),
    onDenied: vi.fn(),
  });
  try {
    expect(await cache.query(banner)).toEqual(saved);
    const lateRead = Promise.allSettled([
      cache.query({ ...banner, staleTime: 0 }),
    ]);
    await started.promise;
    await cache.query(
      projectManagementQueryOptions({
        client,
        userId,
        locale: "en",
        isCurrentOwner: () => true,
        onError: vi.fn(),
      }),
    );
    pending.resolve(Response.json(saved));
    await lateRead;
    expect(cache.getQueryData(banner.queryKey)).toBeUndefined();
  } finally {
    cache.clear();
  }
});

it("losing a project removes cached email data and supersedes a pending translated read", async () => {
  const cache = new QueryClient();
  const scope = {
    projectSlugId: "tR4eeOT",
    conversationSlugId: "email001",
  };
  const started = Promise.withResolvers<undefined>();
  const late = Promise.withResolvers<Response>();
  const workspace = {
    success: true,
    conversations: [],
    maxSelection: 1,
    testDestinationEmail: "facilitator@example.invalid",
  };
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(workspace))
      .mockImplementationOnce(() => {
        started.resolve(undefined);
        return late.promise;
      })
      .mockResolvedValueOnce(Response.json({ projects: [] }))
      .mockResolvedValueOnce(
        Response.json({ success: false, reason: "context_not_found" }),
      ),
  });
  const session = { client, userId: "member", reportSessionError: vi.fn() };
  const email = (locale: Locale) =>
    projectEmailWorkspaceOptions({ session, scope, locale, enabled: true });
  const english = email("en");
  await cache.query(english);
  const open = new QueryObserver(cache, english);
  const unsubscribe = open.subscribe(vi.fn());
  try {
    const french = email("fr");
    const pending = Promise.allSettled([cache.query(french)]);
    await started.promise;
    await cache.query(
      projectManagementQueryOptions({
        client,
        userId: session.userId,
        locale: "en",
        isCurrentOwner: () => true,
        onError: vi.fn(),
      }),
    );
    late.resolve(Response.json(workspace));
    await pending;
    expect(open.getCurrentResult().data).not.toEqual(workspace);
    expect(cache.getQueryData(french.queryKey)).toBeUndefined();
  } finally {
    unsubscribe();
    cache.clear();
  }
});

it("a stalled error body cannot turn a project denial into a retryable outage", async () => {
  vi.useFakeTimers();
  const cache = new QueryClient();
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(new Response(new ReadableStream(), { status: 403 }));
  const options = projectManagementQueryOptions({
    client: createApiClient({
      apiOrigin: new URL("https://api.example"),
      fetch,
    }),
    userId: "manager",
    locale: "en",
    isCurrentOwner: () => true,
    onError: vi.fn(),
  });
  try {
    await Promise.all([
      expect(cache.query(options)).resolves.toBe("denied"),
      vi.advanceTimersByTimeAsync(20_000),
    ]);
    expect(fetch).toHaveBeenCalledOnce();
  } finally {
    cache.clear();
    vi.useRealTimers();
  }
});

it.each([401, 403])(
  "a %i in French revokes even a late English list",
  async (status) => {
    const cache = new QueryClient();
    const started = Promise.withResolvers<undefined>();
    const lateReply = Promise.withResolvers<Response>();
    const projects = [
      {
        projectSlugId: "tR4eeOT",
        title: "Budget consultation",
        directoryVisibility: "unlisted",
        managingOrganizationNames: ["Town council"],
        access: "managing",
        managementOrganizationSlugIds: ["test-organization-slug"],
        conversationCount: 0,
      },
    ];
    const client = createApiClient({
      apiOrigin: new URL("https://api.example"),
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json({ projects }))
        .mockImplementationOnce(() => {
          started.resolve(undefined);
          return lateReply.promise;
        })
        .mockResolvedValueOnce(new Response(null, { status }))
        .mockResolvedValueOnce(
          new Response(null, { status: 503, headers: { "Retry-After": "30" } }),
        ),
    });
    const list = (locale: Locale) =>
      projectManagementQueryOptions({
        client,
        locale,
        userId: "member",
        isCurrentOwner: () => true,
        onError: vi.fn(),
      });
    try {
      const english = list("en");
      expect(await cache.query(english)).toEqual({ projects });
      const pending = Promise.allSettled([
        cache.query({ ...english, staleTime: 0 }),
      ]);
      await started.promise;
      expect(await cache.query(list("fr"))).toBe("denied");
      lateReply.resolve(Response.json({ projects }));
      await pending;
      await expect(cache.query(english)).rejects.toMatchObject({
        failure: { status: 503 },
      });
      expect(cache.getQueryData(english.queryKey)).toBeUndefined();
    } finally {
      cache.clear();
    }
  },
);

it.each(["complete list", "denial"] as const)(
  "a %s updates an open translated list and supersedes a pending first read",
  async (outcome) => {
    const cache = new QueryClient();
    const started = Promise.withResolvers<undefined>();
    const late = Promise.withResolvers<Response>();
    const project = {
      projectSlugId: "tR4eeOT",
      title: "Budget consultation",
      directoryVisibility: "unlisted",
      managingOrganizationNames: [],
      access: "managing",
      managementOrganizationSlugIds: ["test-organization-slug"],
      conversationCount: 0,
    };
    const client = createApiClient({
      apiOrigin: new URL("https://api.example"),
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json({ projects: [project] }))
        .mockImplementationOnce(() => {
          started.resolve(undefined);
          return late.promise;
        })
        .mockResolvedValueOnce(
          outcome === "denial"
            ? new Response(null, { status: 403 })
            : Response.json({ projects: [] }),
        ),
    });
    const list = (locale: Locale) =>
      projectManagementQueryOptions({
        client,
        locale,
        userId: "member",
        isCurrentOwner: () => true,
        onError: vi.fn(),
      });
    const english = list("en");
    const german = list("de");
    await cache.query(english);
    const open = new QueryObserver(cache, english);
    const unsubscribe = open.subscribe(vi.fn());
    try {
      const pending = Promise.allSettled([cache.query(german)]);
      await started.promise;
      await cache.query(list("fr"));
      late.resolve(Response.json({ projects: [project] }));
      await pending;
      expect(open.getCurrentResult().data).toEqual(
        outcome === "denial" ? "denied" : { projects: [] },
      );
      expect(cache.getQueryData(german.queryKey)).toBeUndefined();
    } finally {
      unsubscribe();
      cache.clear();
    }
  },
);
