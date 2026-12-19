import type { ServerLoadEvent } from "@sveltejs/kit";

import {
  createPublicConversationPageClient,
  fetchConversationPage,
  type InitialConversationPage,
} from "#lib/api/conversation-page-query.js";
import type {
  ExploreProjectInput,
  InitialExploreProjects,
} from "#lib/api/explore-projects.js";
import { postApiV1ConversationIndexing } from "#lib/api/generated/sdk.gen.js";
import type { OrganizationInitialPage } from "#lib/api/organization-pages.js";
import {
  fetchParticipantProjectFirstPage,
  type InitialParticipantProject,
} from "#lib/api/participant-project-page.js";
import * as m from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";
import type { SeoData } from "#lib/seo.js";
import {
  exploreSearchQuery,
  exploreSearchTab,
  isEmbedRoute,
  isParticipantRoute,
  newShelfPreviewSize,
} from "$logic/agora/participant-paths.js";

import { publicProjectSlugSchema } from "../../../../shared/src/types/project-links.js";
import { loadExploreProjects } from "./read-explore-projects.js";
import { loadOrganizationPage } from "./read-organization-page.js";
import { readParticipantPage } from "./read-participant-page.js";

interface PublicDocument {
  seo?: SeoData;
  // A banner can appear in a link preview without publishing a canonical URL.
  shareImage?: string;
  status?: 404 | 503;
  initial?: OrganizationInitialPage;
  initialProjects?: InitialExploreProjects;
  project?: InitialParticipantProject;
  conversation?: InitialConversationPage;
}

function metadata({
  path,
  title,
  description,
}: {
  path: string;
  title: string;
  description?: string;
}): SeoData {
  return {
    canonicalPath: path,
    title: `${title} · ${m.brand_name()}`,
    description: description ?? title,
    ogType: "website",
  };
}

async function participantDocument({
  request,
  fetch,
  params,
  route,
}: ServerLoadEvent): Promise<PublicDocument> {
  const { conversationSlugId, projectAddress } = params;
  const client = createPublicConversationPageClient(fetch);
  const locale = getLocale();
  if (conversationSlugId) {
    const failed = {
      status: 503,
      conversation: { kind: "failed" },
    } satisfies PublicDocument;
    if (!client) return failed;
    const [page, policy] = await Promise.all([
      readParticipantPage({
        request,
        read: (signal) =>
          fetchConversationPage({
            client,
            conversationSlugId,
            publicSlug: projectAddress,
            locale,
            signal,
          }),
      }),
      // Public readability is not consent to discovery. Fail closed even
      // when the page loads but the independent primary-side policy fails.
      isEmbedRoute(route.id)
        ? undefined
        : readParticipantPage({
            request,
            purpose: "metadata",
            read: async (signal) => {
              const { data } = await postApiV1ConversationIndexing({
                client,
                body: { conversationSlugId },
                signal,
                throwOnError: true,
              });
              return data;
            },
          }),
    ]);
    if (!page) return failed;
    if (page.kind === "unavailable") return { status: 404 };
    const updatedAt = Date.now();
    if (page.kind === "standalone")
      return { conversation: { kind: "standalone", updatedAt } };
    const { conversation } = page;
    return {
      conversation: { kind: "loaded", conversation, updatedAt },
      shareImage: isEmbedRoute(route.id)
        ? undefined
        : conversation.bannerImageUrl,
      seo: policy?.isIndexed
        ? metadata({
            path: `/conversation/${conversation.conversationSlugId}`,
            title: conversation.displayContent.content.title,
            description: conversation.projectTitle,
          })
        : undefined,
    };
  }
  const failed = {
    status: 503,
    project: { kind: "failed" },
  } satisfies PublicDocument;
  if (!client || !projectAddress) return failed;
  const page = await readParticipantPage({
    request,
    read: (signal) =>
      fetchParticipantProjectFirstPage({
        client,
        projectAddress,
        locale,
        signal,
      }),
  });
  if (!page) return failed;
  const project: InitialParticipantProject = {
    kind: "loaded",
    page,
    updatedAt: Date.now(),
  };
  if (page.kind === "unavailable") return { project, status: 404 };
  // Fastify resolves a public slug only for a currently listed project.
  // The legacy project/indexing endpoint checks a different (Vue) slug.
  const slug = publicProjectSlugSchema.safeParse(projectAddress);
  return {
    project,
    shareImage: page.data.project.bannerImageUrl,
    seo: slug.success
      ? metadata({
          path: `/project/${slug.data}`,
          title: page.data.project.title,
          description: page.data.project.subtitle,
        })
      : undefined,
  };
}

function isExploreRoute(
  id: ServerLoadEvent["route"]["id"],
): id is Extract<ServerLoadEvent["route"]["id"], `/(agora)/explore${string}`> {
  return !!id?.startsWith("/(agora)/explore");
}

export async function readPublicDocument(
  event: ServerLoadEvent,
): Promise<PublicDocument | undefined> {
  const id = event.route.id;
  if (isParticipantRoute(id)) return participantDocument(event);
  if (!isExploreRoute(id)) return;
  const search = event.url.searchParams;
  const query = id === "/(agora)/explore" ? "" : exploreSearchQuery(event.url);
  const tab = exploreSearchTab(search.get("tab"));
  let input: ExploreProjectInput | undefined;
  let organizations = false;
  let seo: SeoData | undefined;
  switch (id) {
    case "/(agora)/explore":
      organizations = true;
      input = { kind: "shelves", previewSize: 4 };
      seo = metadata({
        path: "/explore",
        title: m.app_nav_explore(),
        description: m.explore_intro(),
      });
      break;
    case "/(agora)/explore/active":
      input = { kind: "active" };
      seo = metadata({
        path: "/explore/active",
        title: m.explore_active(),
        description: m.explore_intro(),
      });
      break;
    case "/(agora)/explore/new":
      input = {
        kind: "new",
        previewSize: newShelfPreviewSize(search.get("previews")),
      };
      seo = metadata({
        path: "/explore/new",
        title: m.explore_new(),
        description: m.explore_intro(),
      });
      break;
    case "/(agora)/explore/search":
      organizations = tab !== "projects";
      if (query && tab !== "organizations") input = { kind: "search", query };
      break;
    case "/(agora)/explore/organizations":
      organizations = true;
      if (!query)
        seo = metadata({
          path: "/explore/organizations",
          title: m.explore_organizations(),
          description: m.explore_intro(),
        });
      break;
    case "/(agora)/explore/organizations/[organizationSlug]":
      organizations = true;
      break;
  }
  const [initial, initialProjects] = await Promise.all([
    organizations ? loadOrganizationPage({ event, query }) : undefined,
    loadExploreProjects({ event, input }),
  ]);
  if (initial?.page && "found" in initial.page) {
    if (!initial.page.found) return { initial, status: 404 };
    const { profile } = initial.page;
    if (!query)
      seo = metadata({
        path: `/explore/organizations/${profile.organizationHandle}`,
        title: profile.displayName,
        description: profile.description,
      });
  }
  if ((initial && !initial.page) || (input && !initialProjects?.page))
    return { initial, initialProjects, status: 503 };
  return { initial, initialProjects, seo };
}
