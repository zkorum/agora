import { QueryClient, QueryObserver } from "@tanstack/svelte-query";
import { expect, it, vi } from "vitest";

import { activitySurveyReportOptions } from "./activity-survey-report.js";
import { createApiClient } from "./create-api-client.js";
import { managementConversationMethodOptions } from "./management-conversation-method.js";
import { organizationMembershipsQueryOptions } from "./organization-roster.js";
import { projectManagementQueryOptions } from "./project-management-query.js";
import { projectOwnershipOptions } from "./project-ownership.js";

it("a demotion retires open and delayed private reports, keeping independent grants and moderation", async () => {
  const cache = new QueryClient();
  const userId = "manager";
  const town = "test-organization-slug";
  const partner = "tR4eeOTjts8T-Yin-MockQ";
  const project = {
    projectManagementSlugId: "mEiwYH9VbYEe31_jj56vvA",
    access: "managing",
    title: "Budget",
    directoryVisibility: "unlisted",
    managementOrganizationSlugIds: [town],
    managingOrganizationNames: ["Council"],
    conversationCount: 1,
  };
  const shared = {
    ...project,
    projectManagementSlugId: "qB-lWumbf9JzvJwk8sdBgQ",
    managementOrganizationSlugIds: [town, partner],
  };
  const report = {
    kind: "report",
    hasSurvey: true,
    basis: "current",
    rows: [],
    suppressionThreshold: 5,
  };
  const started = Promise.withResolvers<undefined>();
  const late = Promise.withResolvers<Response>();
  let partnerRole: "manager" | "moderator" = "manager";
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: async (request) => {
      if (!(request instanceof Request)) throw new Error("Missing request");
      if (request.url.endsWith("/project/management/list"))
        return Response.json({ projects: [project, shared] });
      if (request.url.endsWith("/organization/memberships/list"))
        return Response.json({
          organizations: [
            { organizationSlugId: town, name: "Council", role: "moderator" },
            { organizationSlugId: partner, name: "Council", role: partnerRole },
          ],
        });
      if (request.url.endsWith("/ownership/read"))
        return Response.json({
          owners: [{ organizationSlugId: partner, name: "Council" }],
          senderSlugIds: [partner],
          invitations: [],
        });
      if (request.url.endsWith("/resolve"))
        return Response.json({
          method: "polis",
          projectManagementSlugId: (await request.text()).includes("shared")
            ? shared.projectManagementSlugId
            : project.projectManagementSlugId,
        });
      if (request.headers.get("Accept-Language") === "fr") {
        started.resolve(undefined);
        return await late.promise;
      }
      return Response.json(report);
    },
  });
  const scope = { client, getUserId: () => userId, onSessionError: vi.fn() };
  const method = (
    conversationSlugId: string,
    section: "moderation" | "analysis",
  ) =>
    managementConversationMethodOptions({
      ...scope,
      body: { conversationSlugId, section },
    });
  const survey = (conversationSlugId: string, locale: "en" | "fr") =>
    activitySurveyReportOptions({
      ...scope,
      conversationSlugId,
      locale,
      audience: "management",
    });
  const english = survey("budget", "en");
  const french = survey("budget", "fr");
  const other = survey("shared", "en");
  const moderation = method("budget", "moderation");
  const ownership = projectOwnershipOptions({
    session: { client, userId, reportSessionError: vi.fn() },
    projectManagementSlugId: shared.projectManagementSlugId,
    locale: "en",
  });
  const open = new QueryObserver(cache, { ...english, enabled: false });
  const unsubscribe = open.subscribe(vi.fn());
  try {
    await cache.query(
      projectManagementQueryOptions({
        client,
        userId,
        locale: "en",
        isCurrentOwner: () => true,
        onError: vi.fn(),
      }),
    );
    await cache.query(method("budget", "analysis"));
    await cache.query(method("shared", "analysis"));
    await cache.query(moderation);
    await cache.query(ownership);
    await cache.query(other);
    await cache.query(english);
    expect(open.getCurrentResult().data).toEqual(report);
    const reading = Promise.allSettled([cache.query(french)]);
    await started.promise;
    await cache.query(organizationMembershipsQueryOptions(scope));
    late.resolve(Response.json(report));
    await reading;
    expect(open.getCurrentResult().data).toBeUndefined();
    expect(cache.getQueryData(french.queryKey)).toBeUndefined();
    expect(cache.getQueryData(other.queryKey)).toEqual(report);
    expect(cache.getQueryData(ownership.queryKey)).toBeUndefined();
    expect(cache.getQueryData(moderation.queryKey)).toMatchObject({
      method: "polis",
    });
    partnerRole = "moderator";
    await cache.query(
      organizationMembershipsQueryOptions({ ...scope, locale: "fr" }),
    );
    expect(cache.getQueryData(other.queryKey)).toBeUndefined();
    expect(cache.getQueryData(moderation.queryKey)).toMatchObject({
      method: "polis",
    });
  } finally {
    unsubscribe();
    cache.clear();
  }
});
