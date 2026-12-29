import type { ServerLoadEvent } from "@sveltejs/kit";
import { convert } from "html-to-text";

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

import { loadExploreProjects } from "./read-explore-projects.js";
import { loadOrganizationPage } from "./read-organization-page.js";
import { readParticipantPage } from "./read-participant-page.js";
import { shareImage } from "./share-image.js";

interface PublicDocument {
  seo?: SeoData;
  shareImage?: string;
  status?: 404 | 503;
  initial?: OrganizationInitialPage;
  initialProjects?: InitialExploreProjects;
  project?: InitialParticipantProject;
  conversation?: InitialConversationPage;
}

function excerpt(html: string | undefined) {
  if (!html) return;
  return (
    convert(html, {
      wordwrap: false,
      selectors: [
        { selector: "a", options: { ignoreHref: true } },
        { selector: "img", format: "skip" },
      ],
    }).trim() || undefined
  );
}

function metadata({
  path,
  title,
  description,
  preview,
}: {
  path: string;
  title: string;
  description?: string;
  preview?: ReturnType<typeof shareImage>;
}): SeoData {
  const summary = description?.replace(/\s+/gu, " ").trim();
  const text = summary?.length ? summary : title;
  const characters = Array.from(text);
  const prefix = characters.slice(0, 159).join("");
  const boundary = prefix.lastIndexOf(" ");
  return {
    canonicalPath: path,
    title: `${title} · ${m.brand_name()}`,
    socialTitle: title,
    description:
      characters.length <= 160
        ? text
        : `${boundary > 110 ? prefix.slice(0, boundary) : prefix}…`,
    ogType: "website",
    ...preview,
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
    const { conversation } = page;
    return {
      conversation: { kind: "loaded", conversation, updatedAt },
      shareImage: isEmbedRoute(route.id)
        ? undefined
        : conversation.bannerImageUrl,
      seo: policy?.isIndexed
        ? metadata({
            path: `${conversation.publicProjectSlug ? `/project/${conversation.publicProjectSlug}` : ""}/activity/${conversation.conversationSlugId}`,
            title: conversation.displayContent.content.title,
            description:
              excerpt(conversation.displayContent.content.body) ??
              conversation.projectTitle,
            preview: shareImage({
              kind: conversation.presentation.conversationType,
              gradient: conversation.bannerGradient,
              image: conversation.bannerImageUrl,
            }),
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
  return {
    project,
    shareImage: page.data.project.bannerImageUrl,
    seo:
      page.data.project.directoryVisibility === "listed"
        ? metadata({
            path: `/project/${page.data.project.publicSlug ?? projectAddress}`,
            title: page.data.project.title,
            description: page.data.project.subtitle?.trim()
              ? page.data.project.subtitle
              : excerpt(page.data.project.bodyHtml),
            preview: shareImage({
              kind: "project",
              gradient: page.data.project.bannerGradient,
              image: page.data.project.bannerImageUrl,
            }),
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
        preview: shareImage({ kind: "organization", image: profile.imageUrl }),
      });
  }
  if ((initial && !initial.page) || (input && !initialProjects?.page))
    return { initial, initialProjects, status: 503 };
  return { initial, initialProjects, seo };
}
