import { expect, type Page, test as base } from "@playwright/test";
import type { ServerResponse } from "node:http";
import { json } from "node:stream/consumers";
import { setTimeout as wait } from "node:timers/promises";
import sharp from "sharp";
import { z } from "zod";

import type {
  PostApiV1AuthSessionResponse,
  PostApiV1ContentTranslationRequestResponse,
  PostApiV1ConversationPageBrandedResponse,
  PostApiV1ConversationPageFetchResponse,
  PostApiV1ConversationParticipantComparisonsReadResponse,
  PostApiV1ConversationParticipantComparisonsReportResponse,
  PostApiV1ConversationParticipantGatheringReadResponse,
  PostApiV1ConversationParticipantGatheringReportResponse,
  PostApiV1ConversationParticipantMappingReportLabelsResponse,
  PostApiV1ConversationParticipantMappingReportResponse,
  PostApiV1ConversationParticipantMappingVotesResponse,
  PostApiV1ConversationParticipantOnboardingStatusResponse,
  PostApiV1ConversationParticipantOnboardingSurveyReadResponse,
  PostApiV1ConversationParticipantQvReadResponse,
  PostApiV1ConversationParticipantQvResultsResponse,
  PostApiV1ConversationParticipantSurveyReportResponse,
  PostApiV1ProjectParticipantPageNavigationResponse,
  PostApiV1ConversationSubmissionReadResponse,
  PostApiV1GatheringResponsesListResponse,
  PostApiV1OpinionFetchCommentStatsByConversationResponse,
  PostApiV1OpinionFetchPageResponse,
  PostApiV1ConversationParticipantMappingTurnResponse,
  PostApiV1ParticipantHistoryRecordResponse,
  PostApiV1ParticipantTranslationRequestResponse,
  PostApiV1PrioritizationQvSaveResponse,
  PostApiV1ProjectDocumentAccessResponse,
  PostApiV1ProjectParticipantPageConversationsFetchResponse,
  PostApiV1ProjectParticipantPageDocumentsFetchResponse,
  PostApiV1ProjectParticipantPageFetchResponse,
} from "#lib/api/generated/types.gen.js";
import type { MappingReport } from "#lib/api/mapping-report.js";

import { zodAnalysisView } from "../../shared/src/types/zod.js";
import ar from "../messages/ar.json" with { type: "json" };
import en from "../messages/en.json" with { type: "json" };
import fr from "../messages/fr.json" with { type: "json" };
import { provisionExistingDevice } from "./scenarios/existing-device.js";
import { observeApi } from "./scenarios/observe-api.js";
import {
  type ParticipantApiHandler,
  withParticipantApi,
} from "./scenarios/participant-api.js";
import {
  openInteractivePage,
  openLink,
} from "./scenarios/participant-navigation.js";
import {
  completeEmailLogin,
  mockEmptyProjectList,
  mockQuietWorkspace,
  mockReturningLogin,
  mockSession,
  provisionSignedInDevice,
  signedInSession,
} from "./scenarios/workspace-session.js";

const listedAddress = "neighbourhood";
const bannerPath = "/api/v1/media/images/abcdefghijklmnopqrstuv";
const invitation = "p_abcdefg";
const sameNameInvitation = "p_zyxwvut";
const firstPath = "/api/v1/project/participant/page/fetch";
const translationPath = "/api/v1/participant/translation/request";
const mappingReportPath = "/api/v1/conversation/participant/mapping/report";
const firstVersion = "1b907977-39d3-4dcc-a528-7dfb0e1e0001";
const nextPath = "/api/v1/project/participant/page/conversations/fetch";
const brandedPath = "/api/v1/conversation/page/branded";
const brandedActivity = `/project/${listedAddress}/activity/activity`;
const formerAddress = "former-neighbourhood";
const requestBody = z.object({
  projectAddress: z.string(),
  search: z.string().optional(),
  cursor: z.object({ position: z.int(), revision: z.int() }).optional(),
});

interface ProjectApi {
  requests: {
    language: string | undefined;
    auth: string | undefined;
    fromBrowser: boolean;
  }[];
  nextAttempts: number;
  singleCard?: boolean;
  participationCount?: number;
  invitationPublicSlug?: string;
  cardDescription?: string;
  documentCount?: number;
  activityIndexed?: boolean | "stalled";
  overviewFails: boolean;
  allowSignedRead: boolean;
  participationRestriction?: PostApiV1ConversationPageFetchResponse["participationRestriction"];
  streams: Map<ServerResponse, string[]>;
  streamConnections: number;
  onStreamConnected?: () => void;
  conversationClosed: boolean;
  conversationType?: "polis" | "prioritizing" | "qv";
  votingPresentation?: "list" | "one_at_a_time";
  comparisonMethod?: "pairwise" | "bws";
  mappingReportParticipants?: number;
  mappingDescriptionAction?: NonNullable<
    MappingReport["frame"]
  >["descriptionAction"];
  mappingOptions?: MappingReport["analysisView"]["options"];
  mappingLabels?: PostApiV1ConversationParticipantMappingReportLabelsResponse["labels"];
  mappingMainLabels?: PostApiV1ConversationParticipantMappingReportLabelsResponse["labels"];
  mappingStatement?: string;
  mappingStatementVersion?: string;
  mappingTranslationEnabled?: boolean;
  missedMappingRedaction?: true;
  holdStreamReady?: boolean;
  conversationTranslation?: PostApiV1ConversationPageFetchResponse["translation"];
  linkedConversation?: PostApiV1ConversationPageFetchResponse["linkedConversation"];
  bannerImageUrl?: string;
  projectTranslation?: NonNullable<
    PostApiV1ProjectParticipantPageFetchResponse["project"]["translation"]
  >;
  cardTranslation?: NonNullable<
    PostApiV1ProjectParticipantPageFetchResponse["conversations"][number]["translation"]
  >;
}

const test = base.extend<{ projectApi: ProjectApi }>({
  projectApi: async ({ baseURL }, use) => {
    const date = "2026-01-08T12:00:00.000Z";
    const lastVersion = "1b907977-39d3-4dcc-a528-7dfb0e1e0002";
    const api: ProjectApi = {
      requests: [],
      nextAttempts: 0,
      overviewFails: false,
      allowSignedRead: false,
      streams: new Map(),
      streamConnections: 0,
      conversationClosed: false,
    };
    const handle: ParticipantApiHandler = async ({ req, res, url }) => {
      if (req.url === bannerPath) {
        const banner = await sharp({
          create: {
            width: 878,
            height: 170,
            channels: 3,
            background: "#fa2040",
          },
        })
          .png()
          .toBuffer();
        res.writeHead(200, { "Content-Type": "image/png" }).end(banner);
        return;
      }
      if (req.url === "/api/v1/conversation/indexing") {
        if (api.activityIndexed === "stalled") return;
        if (api.activityIndexed === undefined) res.writeHead(404).end();
        else res.end(JSON.stringify({ isIndexed: api.activityIndexed }));
        return;
      }
      if (url.pathname === "/api/v1/realtime/stream") {
        const topics = url.searchParams.getAll("topic");
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-store",
        });
        api.streamConnections++;
        api.streams.set(res, topics);
        api.onStreamConnected?.();
        res.once("close", () => api.streams.delete(res));
        if (api.holdStreamReady) {
          res.write("retry: 25\n\n");
          return;
        }
        res.write(
          `retry: 25\nevent: subscription_ready\ndata: ${JSON.stringify({ topics, timestamp: Date.now() })}\n\n`,
        );
        if (
          api.missedMappingRedaction &&
          url.searchParams.get("conversationSlugId") === "activity" &&
          req.headers["last-event-id"] === "delivery:2"
        ) {
          res.write(
            `id: delivery:3\nevent: opinion_redacted\ndata: ${JSON.stringify({
              conversationSlugId: "activity",
              opinions: [{ opinionSlugId: "statement", action: "redact" }],
              timestamp: Date.now(),
            })}\n\n`,
          );
        }
        return;
      }
      if (req.url === `${mappingReportPath}/labels`) {
        res.end(
          JSON.stringify({
            labels: api.mappingLabels ?? {},
            groupDescriptionDisplay: {
              displayedLocale: api.mappingLabels ? "en" : null,
            },
          } satisfies PostApiV1ConversationParticipantMappingReportLabelsResponse),
        );
        return;
      }
      if (
        req.url === mappingReportPath &&
        api.mappingReportParticipants !== undefined
      ) {
        const request = z
          .object({
            checkpointSlugId: z.string().optional(),
            analysisView: zodAnalysisView.default("facilitator_preference"),
          })
          .parse(await json(req));
        const count = request.checkpointSlugId
          ? 2
          : api.mappingReportParticipants;
        const unavailable = api.mappingOptions?.some(
          ({ view, status }) =>
            view === request.analysisView && status === "unavailable",
        );
        const counters = {
          opinionCount: 0,
          voteCount: 0,
          participantCount: count,
          totalOpinionCount: 0,
          totalVoteCount: 0,
          totalParticipantCount: count,
          moderatedOpinionCount: 0,
          hiddenOpinionCount: 0,
          isClosed: false,
        };
        const mainLabels =
          request.analysisView === "facilitator_preference"
            ? api.mappingMainLabels
            : undefined;
        const report = {
          kind: "report",
          isClosed: false,
          hasSurvey: true,
          counters,
          checkpoints: [
            {
              ...counters,
              participantCount: 2,
              totalParticipantCount: 2,
              checkpointSlugId: "checkpt1",
              createdAt: date,
              activatedAt: date,
              reasons: [
                {
                  reason: "first_displayable_analysis",
                  groupCount: null,
                  previousGroupCount: null,
                  participantCount: null,
                  participantMilestone: null,
                  voteCount: null,
                  voteMilestone: null,
                },
              ],
            },
          ],
          analysisView: {
            requestedView: request.analysisView,
            canonicalView: request.analysisView,
            resolvedGroupCount: unavailable ? null : 2,
            options: api.mappingOptions ?? [],
          },
          frame: {
            descriptionCursor:
              request.analysisView === "2"
                ? `frame-${String(count)}-two`
                : `frame-${String(count)}`,
            descriptionAction: mainLabels
              ? undefined
              : api.mappingDescriptionAction,
            groups: {
              "0": {
                key: "0",
                numUsers: 1,
                isUserInCluster: false,
                representativeOpinionIds: [],
              },
              "1": {
                key: "1",
                numUsers: count - 1,
                isUserInCluster: false,
                representativeOpinionIds: [],
              },
            },
            labels: mainLabels ?? api.mappingLabels ?? {},
            outcomes: {
              approved: {
                qualifiedOpinionIds: api.mappingStatement ? ["statement"] : [],
                lowerRankedOpinionIds: [],
              },
              rejected: {
                qualifiedOpinionIds: [],
                lowerRankedOpinionIds: api.mappingStatement
                  ? ["statement"]
                  : [],
              },
              divisive: { qualifiedOpinionIds: [], lowerRankedOpinionIds: [] },
            },
          },
          opinions: api.mappingStatement
            ? [
                {
                  opinionSlugId: "statement",
                  votes: { numAgrees: count, numDisagrees: 0, numPasses: 0 },
                  isSeed: true,
                  content: {
                    status: "visible",
                    html: api.mappingStatement,
                    sourceLanguageCode: "en",
                    moderation: { status: "unmoderated" },
                    displayContent: {
                      status: "available",
                      sourceVersion:
                        api.mappingStatementVersion ?? firstVersion,
                      mode: "original",
                      content: { content: api.mappingStatement },
                      translationControl:
                        api.mappingTranslationEnabled &&
                        req.headers.authorization
                          ? {
                              status: "not_requested",
                              alternateMode: "translated",
                              canRequestAlternate: true,
                            }
                          : null,
                    },
                  },
                },
              ]
            : [],
        } satisfies PostApiV1ConversationParticipantMappingReportResponse;
        res.end(
          JSON.stringify(
            unavailable ? { ...report, frame: undefined } : report,
          ),
        );
        return;
      }
      if (
        req.url !== firstPath &&
        req.url !== nextPath &&
        req.url !== brandedPath &&
        req.url !== "/api/v1/conversation/page/fetch" &&
        req.url !== "/api/v1/project/participant/page/navigation"
      ) {
        res.writeHead(404).end();
        return;
      }
      if (req.headers.authorization !== undefined && !api.allowSignedRead) {
        res.writeHead(401).end();
        return;
      }
      if (
        req.url === "/api/v1/conversation/page/fetch" ||
        req.url === brandedPath
      ) {
        const request = z
          .object({
            conversationSlugId: z.string(),
            publicSlug: z.string().optional(),
          })
          .parse(await json(req));
        if (
          request.conversationSlugId !== "activity" ||
          (req.url === brandedPath && request.publicSlug !== listedAddress)
        ) {
          res.writeHead(404).end();
          return;
        }
        const conversation: PostApiV1ConversationPageFetchResponse = {
          preModerationEnabled: !!api.participationRestriction,
          participationRestriction: req.headers.authorization
            ? api.participationRestriction
            : undefined,
          participantStatements:
            api.conversationType === "polis"
              ? { supported: true, enabled: true }
              : { supported: false },
          conversationSlugId: "activity",
          presentation:
            api.conversationType === "polis"
              ? {
                  conversationType: "polis",
                  votingPresentation: api.votingPresentation ?? "list",
                }
              : api.conversationType === "qv"
                ? {
                    conversationType: "prioritizing",
                    prioritizationType: "qv",
                    creditPricing: "quadratic",
                    allowOpposition: true,
                  }
                : api.conversationType === "prioritizing"
                  ? {
                      conversationType: "prioritizing",
                      prioritizationType: "comparisons",
                      comparisonMethod: api.comparisonMethod ?? "pairwise",
                    }
                  : { conversationType: "gathering" },
          isClosed: api.conversationClosed,
          linkedConversation: api.linkedConversation,
          projectSlugId: "abcdefg",
          projectTitle: "The neighbourhood",
          bannerImageUrl: api.bannerImageUrl,
          bannerGradient: "mint",
          translation: api.conversationTranslation,
          displayContent: {
            sourceVersion: firstVersion,
            status: "available",
            mode: "original",
            content: {
              title: "Neighbourhood notebook",
              body: "<p>Your observations.</p>".repeat(50),
            },
            translationControl: null,
          },
        };
        const branded: PostApiV1ConversationPageBrandedResponse = {
          kind: "branded",
          conversation: {
            ...conversation,
            publicProjectSlug: listedAddress,
          },
        };
        res.end(
          JSON.stringify(req.url === brandedPath ? branded : conversation),
        );
        return;
      }
      if (req.url === "/api/v1/project/participant/page/navigation") {
        const body = z
          .object({
            conversationSlugIds: z.array(z.string()),
            projectAddress: z.string(),
          })
          .parse(await json(req));
        const matches =
          body.conversationSlugIds.includes("activity") &&
          body.projectAddress === invitation
            ? [
                {
                  conversationSlugId: "activity",
                  sourceVersion: firstVersion,
                },
              ]
            : [];
        res.setHeader("Cache-Control", "private, no-store");
        res.end(
          JSON.stringify({
            matches,
          } satisfies PostApiV1ProjectParticipantPageNavigationResponse),
        );
        return;
      }
      api.requests.push({
        language: req.headers["accept-language"],
        auth: req.headers.authorization,
        fromBrowser: req.headers["user-agent"]?.includes("Chrome") === true,
      });
      const body = requestBody.parse(await json(req));
      if (req.url === firstPath && api.overviewFails) {
        res.writeHead(503).end();
        return;
      }
      if (
        (body.projectAddress !== listedAddress &&
          body.projectAddress !== invitation &&
          body.projectAddress !== sameNameInvitation) ||
        body.search === "unpublished"
      ) {
        res.writeHead(404).end();
        return;
      }
      const french = req.headers["accept-language"] === "fr";
      const isInvitation = body.projectAddress !== listedAddress;
      const summary = {
        contentVersion: firstVersion,
        method: "gathering",
        isClosed: false,
        createdAt: date,
        title: french ? "Carnet du quartier" : "Neighbourhood notebook",
        bodyPlainText:
          api.cardDescription ??
          (french ? "Vos observations." : "Your observations."),
        translation: api.cardTranslation,
      } satisfies Omit<
        PostApiV1ProjectParticipantPageFetchResponse["conversations"][number],
        "isIndexed"
      >;
      const closing = {
        ...summary,
        method: "pairwise",
        contentVersion: lastVersion,
        title: french ? "Choix de la place" : "Square choices",
        isIndexed: false,
        isClosed: true,
      } satisfies PostApiV1ProjectParticipantPageFetchResponse["conversations"][number];
      if (req.url === nextPath) {
        if (body.search && !body.cursor) {
          res.end(
            JSON.stringify({
              conversations: closing.title
                .toLowerCase()
                .includes(body.search.toLowerCase())
                ? [closing]
                : [],
            } satisfies PostApiV1ProjectParticipantPageConversationsFetchResponse),
          );
          return;
        }
        if (body.cursor?.position !== 0 || body.cursor.revision !== 1) {
          res.writeHead(400).end();
          return;
        }
        if (++api.nextAttempts <= 2) {
          res.writeHead(503).end();
          return;
        }
        res.end(
          JSON.stringify({
            conversations: [closing],
          } satisfies PostApiV1ProjectParticipantPageConversationsFetchResponse),
        );
        return;
      }
      const data: PostApiV1ProjectParticipantPageFetchResponse = {
        project: {
          sourceVersion: "0581fb22-f0a0-4790-9722-28a77c118851",
          directoryVisibility: isInvitation ? "unlisted" : "listed",
          publicSlug: isInvitation ? api.invitationPublicSlug : listedAddress,
          title: french ? "Le quartier" : "The neighbourhood",
          bannerImageUrl: api.bannerImageUrl,
          bodyHtml: french ? "<p>Notre place.</p>" : "<p>Our square.</p>",
          translation: api.projectTranslation,
          conversationCount: api.singleCard ? 1 : 2,
          participationCount: api.participationCount ?? 1234,
          voteCount: 5678,
          documentCount: api.documentCount,
          attributions: [],
        },
        conversations: [
          isInvitation
            ? { ...summary, isIndexed: false }
            : { ...summary, isIndexed: true, conversationSlugId: "activity" },
        ],
        nextCursor: api.singleCard ? undefined : { position: 0, revision: 1 },
      };
      res.end(JSON.stringify(data));
    };
    await withParticipantApi({
      baseURL,
      handle,
      async run() {
        try {
          await use(api);
        } finally {
          for (const stream of api.streams.keys()) stream.end();
        }
      },
    });
  },
});

const documentsPath = "**/api/v1/project/participant/page/documents/fetch";
const accessPath = "**/api/v1/project/document/access";
const storageOrigin = "https://documents.example.test";
const report = {
  documentId: firstVersion,
  languageCode: "en",
  name: "Analysis report",
  versions: {
    participant: {
      audience: "participant",
      contentType: "text/html",
      byteSize: 1600,
    },
  },
} satisfies PostApiV1ProjectParticipantPageDocumentsFetchResponse["documents"][number];
const grant = {
  url: `${storageOrigin}/report`,
  expiresAt: new Date(Date.now() + 3600000).toISOString(),
  audience: "participant",
  contentType: "text/html",
  downloadFileName: "report.html",
  htmlScriptsEnabled: false,
} satisfies PostApiV1ProjectDocumentAccessResponse;

test("project documents load on demand and return from fullscreen to the same search and row", async ({
  page,
  projectApi,
}) => {
  projectApi.documentCount = 21;
  const rows = Array.from({ length: 20 }, (_, index) => ({
    ...report,
    documentId: crypto.randomUUID(),
    name: `Report ${String(index + 1)}`,
  }));
  const cursor = rows.at(-1)?.documentId;
  const reads: unknown[] = [];
  await page.route(documentsPath, (route) => {
    const body = z
      .object({
        projectAddress: z.literal(listedAddress),
        expectedIdentity: z.literal("0581fb22-f0a0-4790-9722-28a77c118851"),
        cursor: z.uuid().optional(),
        search: z.string().optional(),
      })
      .parse(route.request().postDataJSON());
    reads.push(body);
    return route.fulfill({
      json: {
        projectSlug: "internal-slug",
        documents: body.cursor ? [report] : rows,
        nextCursor: body.cursor ? undefined : cursor,
      } satisfies PostApiV1ProjectParticipantPageDocumentsFetchResponse,
    });
  });
  const access: unknown[] = [];
  let offline = false;
  await page.route(accessPath, (route) => {
    access.push(route.request().postDataJSON());
    if (offline) return route.abort("internetdisconnected");
    return route.fulfill({ json: grant });
  });
  const file = Promise.withResolvers<undefined>();
  await page.route(grant.url, async (route) => {
    await file.promise;
    await route.fulfill({
      contentType: "text/html",
      body: "<p>Results</p><script>document.body.textContent='Changed'</script>",
    });
  });
  await mockSession({ page, session: { kind: "visitor" } });
  await openInteractivePage({ page, path: `/project/${listedAddress}` });
  const chip = page.getByRole("button", { name: "Documents 21" });
  await expect(chip).toBeVisible();
  expect(reads).toHaveLength(0);
  await chip.click();
  const list = page.getByRole("dialog", { name: en.project_documents_title });
  const search = list.getByRole("searchbox");
  await expect(list.getByRole("article")).toHaveCount(20);
  await search.fill("report");
  await search.press("Enter");
  await expect.poll(() => reads.at(-1)).toMatchObject({ search: "report" });
  await list.getByRole("article").last().scrollIntoViewIfNeeded();
  const opener = list.getByRole("button", { name: "Preview: Analysis report" });
  await expect(opener).toBeVisible();
  expect(reads.at(-1)).toMatchObject({ search: "report", cursor });
  expect(access).toHaveLength(0);
  await opener.click();
  const viewer = page.getByRole("dialog", { name: report.name });
  const frame = viewer.locator("iframe");
  await expect(frame).toHaveAttribute("sandbox", "");
  await expect(frame).toHaveAttribute("referrerpolicy", "no-referrer");
  await expect(viewer.getByText(en.project_document_loading)).toBeVisible();
  file.resolve(undefined);
  await expect(frame.contentFrame().getByText("Results")).toBeVisible();
  await expect(viewer.getByText(en.project_document_loading)).toBeHidden();
  expect(access).toEqual([
    {
      projectSlug: "internal-slug",
      documentId: report.documentId,
      languageCode: "en",
      audience: "participant",
      mode: "inline",
    },
  ]);
  await page.goBack();
  await expect(opener).toBeFocused();
  await expect(opener).toBeInViewport();
  await expect(search).toHaveValue("report");
  await page.goForward();
  await expect(frame.contentFrame().getByText("Results")).toBeVisible();
  expect(access).toHaveLength(2);
  offline = true;
  await viewer.getByRole("button", { name: en.refresh }).click();
  await expect(viewer.getByText(en.project_document_failed)).toBeVisible();
  await expect(frame.contentFrame().getByText("Results")).toBeVisible();
  offline = false;
  await viewer.getByRole("button", { name: en.auth_retry }).click();
  await expect(viewer.getByText(en.project_document_failed)).toBeHidden();
  await expect(frame.contentFrame().getByText("Results")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(chip).toBeFocused();
});

test("publishing a document refreshes the open list and its project count", async ({
  page,
  projectApi,
}) => {
  projectApi.documentCount = 1;
  const documents = [report];
  await page.route(documentsPath, (route) =>
    route.fulfill({ json: { projectSlug: "internal-slug", documents } }),
  );
  await openInteractivePage({ page, path: `/project/${listedAddress}` });
  await page.getByRole("button", { name: "Documents 1" }).click();
  const list = page.getByRole("dialog", { name: en.project_documents_title });
  await expect(list.getByRole("article")).toHaveCount(1);
  const sourceVersion = "0581fb22-f0a0-4790-9722-28a77c118851";
  await expect.poll(() => projectApi.streams.size).toBe(1);
  const [stream] = projectApi.streams.keys();
  documents.push({
    ...report,
    documentId: crypto.randomUUID(),
    name: "Minutes",
  });
  projectApi.documentCount = 2;
  stream.write(
    `event: project_changed\ndata: ${JSON.stringify({ sourceVersion })}\n\n`,
  );
  await expect(list.getByRole("article")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Documents 2" })).toBeVisible();
});

test("project documents retry failed reads, invalid download origins and storage errors in place", async ({
  page,
  projectApi,
  browserName,
}) => {
  projectApi.documentCount = 1;
  let attempts = 0;
  await page.route(documentsPath, (route) => {
    if (++attempts <= 2) return route.fulfill({ status: 503 });
    return route.fulfill({
      json: { projectSlug: "internal-slug", documents: [report] },
    });
  });
  let downloads = 0;
  await page.route(accessPath, (route) =>
    route.fulfill({
      json:
        ++downloads === 1
          ? { ...grant, url: `${storageOrigin}.invalid/bad` }
          : grant,
    }),
  );
  await page.route(grant.url, (route) => {
    if (downloads === 2)
      return route.fulfill({
        status: 403,
        contentType: "application/xml",
        body: "<Error/>",
      });
    return route.fulfill({
      headers: { "Content-Disposition": 'attachment; filename="report.html"' },
      contentType: "text/html",
      body: "Results",
    });
  });
  await mockSession({ page, session: { kind: "visitor" } });
  await openInteractivePage({ page, path: `/project/${listedAddress}` });
  await page.getByRole("button", { name: "Documents 1" }).click();
  const list = page.getByRole("dialog", { name: en.project_documents_title });
  await expect(list.getByText(en.project_documents_failed)).toBeVisible();
  await list.getByRole("button", { name: en.project_create_retry }).click();
  await expect(list.getByRole("searchbox")).toHaveCount(0);
  const action = list.getByRole("button", { name: /Download:/ });
  await action.click();
  await expect(list.getByText(en.project_document_failed)).toBeVisible();
  const retry = list.getByRole("button", { name: en.auth_retry });
  const rejected = page.waitForResponse(grant.url);
  await retry.click();
  expect((await rejected).status()).toBe(403);
  await expect(list.getByText(en.project_document_failed)).toBeVisible();
  // WebKit only emits download for network attachments, not route.fulfill().
  const attachment = page.waitForResponse(grant.url);
  const download =
    browserName === "webkit" ? undefined : page.waitForEvent("download");
  await retry.focus();
  await retry.press("Enter");
  expect((await attachment).status()).toBe(200);
  if (download)
    expect((await download).suggestedFilename()).toBe("report.html");
  await expect(action).toBeFocused();
  await expect(list.getByText(en.project_document_failed)).toBeHidden();
  expect(await page.pageErrors()).toEqual([]);
});

for (const kind of ["guest", "signed-in"] as const) {
  test(`project documents survive late ${kind} discovery`, async ({
    page,
    projectApi,
  }) => {
    projectApi.documentCount = 1;
    projectApi.allowSignedRead = true;
    await provisionExistingDevice(page);
    await mockQuietWorkspace(page);
    await mockEmptyProjectList(page);
    const discovery = Promise.withResolvers<undefined>();
    await page.route("**/api/v1/auth/session", async (route) => {
      await discovery.promise;
      await route.fulfill({ json: { kind, userId: signedInSession.userId } });
    });
    const restricted = {
      ...report,
      versions: {
        participant: report.versions.participant,
        owner: { ...report.versions.participant, audience: "owner" },
      },
    } satisfies PostApiV1ProjectParticipantPageDocumentsFetchResponse["documents"][number];
    await page.route(documentsPath, (route) =>
      route.fulfill({
        json: {
          projectSlug: "internal-slug",
          documents: [
            route.request().headers().authorization ? restricted : report,
          ],
        },
      }),
    );
    await page.route(accessPath, (route) => route.fulfill({ json: grant }));
    await page.route(grant.url, (route) =>
      route.fulfill({ contentType: "text/html", body: "<p>Results</p>" }),
    );
    const request = page.waitForRequest("**/api/v1/auth/session");
    await page.goto(`/project/${listedAddress}`);
    await request;
    const frame = page.frameLocator("iframe").getByText("Results");
    try {
      await page.getByRole("button", { name: "Documents 1" }).click();
      await page.getByRole("button", { name: /Preview:/ }).click();
      await expect(frame).toBeVisible();
    } finally {
      discovery.resolve(undefined);
    }
    await expect
      .poll(() => projectApi.requests.some(({ auth }) => !!auth))
      .toBe(true);
    await expect(frame).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: /Preview:/ })).toBeFocused();
    await page.keyboard.press("Escape");
    const chip = page.getByRole("button", { name: "Documents 1" });
    await expect(chip).toBeFocused();
    if (kind === "signed-in") {
      await chip.click();
      const opener = page.getByRole("button", {
        name: /Preview: .*Facilitator/,
      });
      await expect(opener).toBeVisible();
      const delayed = Promise.withResolvers<undefined>();
      await page.route(accessPath, async (route) => {
        await delayed.promise;
        await route.fulfill({
          json: { ...grant, audience: "owner", url: `${grant.url}/restricted` },
        });
      });
      let requested = false;
      await page.route(`${grant.url}/restricted`, (route) => {
        requested = true;
        return route.abort();
      });
      const pending = page.waitForRequest(accessPath);
      await opener.click();
      await pending;
      try {
        await mockSession({ page, session: { kind: "signed-out" } });
        await page.evaluate(() =>
          window.dispatchEvent(
            new StorageEvent("storage", {
              key: "agora:device-logout",
              newValue: "confirmed",
            }),
          ),
        );
        await expect(page.getByRole("dialog")).toHaveCount(0);
      } finally {
        delayed.resolve(undefined);
      }
      await chip.click();
      await expect(
        page.getByRole("button", {
          name: "Preview: Analysis report",
          exact: true,
        }),
      ).toBeVisible();
      await expect(opener).toHaveCount(0);
      expect(requested).toBe(false);
    }
    expect(await page.pageErrors()).toEqual([]);
  });
}

test("closing project documents cancels pending access before the mobile sheet finishes closing", async ({
  page,
  projectApi,
}) => {
  await page.setViewportSize({ width: 375, height: 700 });
  projectApi.documentCount = 1;
  await mockSession({ page, session: { kind: "visitor" } });
  await page.route(documentsPath, (route) =>
    route.fulfill({
      json: { projectSlug: "internal-slug", documents: [report] },
    }),
  );
  const release = Promise.withResolvers<undefined>();
  await page.route(accessPath, async (route) => {
    await release.promise;
    await route.fulfill({ json: grant });
  });
  let transferred = false;
  await page.route(grant.url, (route) => {
    transferred = true;
    return route.abort();
  });
  await openInteractivePage({ page, path: `/project/${listedAddress}` });
  const chip = page.getByRole("button", { name: "Documents 1" });
  await chip.click();
  const list = page.getByRole("dialog", { name: en.project_documents_title });
  const pending = page.waitForRequest(accessPath);
  await list.getByRole("button", { name: /Download:/ }).click();
  await pending;
  await page.keyboard.press("Escape");
  release.resolve(undefined);
  await expect(chip).toBeFocused();
  await chip.click();
  await expect(list.getByRole("button", { name: /Download:/ })).toBeEnabled();
  expect(transferred).toBe(false);
});

test("project documents keep restricted previews signed and dismiss them on denial on narrow RTL screens", async ({
  page,
  projectApi,
}) => {
  await page.setViewportSize({ width: 360, height: 690 });
  projectApi.allowSignedRead = true;
  projectApi.documentCount = 1;
  await provisionSignedInDevice(page);
  await mockQuietWorkspace(page);
  await mockEmptyProjectList(page);
  const item = {
    ...report,
    name: "Analysis report ".repeat(8).trim(),
    versions: {
      participant: { ...report.versions.participant, contentType: "text/csv" },
      owner: { ...report.versions.participant, audience: "owner" },
    },
  } satisfies PostApiV1ProjectParticipantPageDocumentsFetchResponse["documents"][number];
  await page.route(documentsPath, (route) => {
    expect(route.request().headers().authorization).toMatch(/^Bearer /);
    return route.fulfill({
      json: { projectSlug: "internal-slug", documents: [item] },
    });
  });
  let denied = false;
  await page.route(accessPath, (route) => {
    expect(route.request().headers().authorization).toMatch(/^Bearer /);
    expect(route.request().postDataJSON()).toMatchObject({
      mode: "inline",
      audience: "owner",
      languageCode: "ar",
    });
    return denied
      ? route.fulfill({ status: 403 })
      : route.fulfill({
          json: { ...grant, audience: "owner", htmlScriptsEnabled: true },
        });
  });
  await page.route(grant.url, (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>Restricted</p>" }),
  );
  await openInteractivePage({ page, path: `/ar/project/${listedAddress}` });
  await page.getByRole("button", { name: ar.project_documents }).click();
  const list = page.getByRole("dialog", { name: ar.project_documents_title });
  await expect(list.getByText(ar.project_document_participant)).toBeVisible();
  await list
    .getByRole("button", { name: new RegExp(ar.project_document_preview) })
    .click();
  const viewer = page.getByRole("dialog", { name: /Analysis report/ });
  await expect(viewer.locator("iframe")).toHaveAttribute(
    "sandbox",
    "allow-scripts",
  );
  expect(await viewer.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  denied = true;
  await viewer.getByRole("button", { name: ar.refresh }).click();
  await expect(list.getByText(ar.project_document_unavailable)).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
});

test("the activity card offers a private misconduct report separate from the project", async ({
  page,
  projectApi,
}) => {
  projectApi.allowSignedRead = true;
  projectApi.singleCard = true;
  await provisionSignedInDevice(page);
  await openInteractivePage({ page, path: `/project/${listedAddress}` });
  const actions = page.getByRole("button", { name: en.abuse_actions });
  await actions.and(page.locator(":not(article *)")).click();
  await page.getByRole("menuitem", { name: en.abuse_project }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(en.abuse_private)).toBeVisible();
  await dialog.getByRole("combobox", { name: en.abuse_reason }).click();
  await expect(page.getByRole("option", { name: en.abuse_spam })).toBeVisible();
  await expect(
    page.getByRole("option", { name: en.abuse_facilitator }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const card = page
    .getByRole("article")
    .getByRole("button", { name: en.abuse_actions });
  await card.click();
  await page.getByRole("menuitem", { name: en.abuse_activity }).click();
  await expect(dialog.getByText(en.abuse_private)).toBeVisible();
  await expect(dialog.getByText(en.abuse_activity_help)).toBeVisible();
  await dialog.getByRole("combobox", { name: en.abuse_reason }).click();
  await page.getByRole("option", { name: en.abuse_facilitator }).click();
  const submit = "**/abuse-report/submit";
  await page.clock.install();
  let writes = 0;
  await page.route(submit, () => {
    writes++;
  });
  const outcome = "**/abuse-report/outcome";
  await page.route(outcome, (route) =>
    route.fulfill({ json: { status: "unconfirmed" } }),
  );
  const submitted = page.waitForRequest(submit);
  const checked = page.waitForRequest(outcome);
  const send = dialog.getByRole("button", { name: en.abuse_send });
  await send.press("Enter");
  const body: unknown = (await submitted).postDataJSON();
  expect(body).toMatchObject({
    target: {
      kind: "projectConversation",
      projectAddress: listedAddress,
      sourceVersion: firstVersion,
    },
    reason: "facilitator_misconduct",
  });
  await expect(send).toBeFocused();
  await expect(send).toHaveAttribute("aria-busy", "true");
  await send.press("Enter");
  await page.clock.fastForward(6_000);
  expect((await checked).postDataJSON()).toEqual(
    z.object({ reportSlugId: z.uuid() }).parse(body),
  );
  await expect(
    dialog.getByText(en.participant_statement_report_unconfirmed),
  ).toBeVisible();
  expect(writes).toBe(1);
});

test("a guest can open sign-in from a project report and return to the menu trigger", async ({
  page,
  projectApi,
}) => {
  projectApi.allowSignedRead = true;
  projectApi.singleCard = true;
  await mockSession({
    page,
    session: { kind: "guest", userId: "09c2a7e3-aa70-49fd-bec1-74ab970850b9" },
  });
  await openInteractivePage({ page, path: `/project/${listedAddress}` });
  const trigger = page
    .getByRole("button", { name: en.abuse_actions })
    .and(page.locator(":not(article *)"));
  await trigger.click();
  await page.getByRole("menuitem", { name: en.abuse_project }).click();
  await page
    .getByRole("dialog", { name: en.abuse_project })
    .getByRole("button", { name: en.app_account_link_guest })
    .click();
  const signIn = page.getByRole("dialog", { name: en.app_account_link_guest });
  await expect(signIn.getByText(en.auth_guest_link_hint)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
});

for (const delivery of ["event", "reconnect"] as const) {
  test(`a pending Mapping translation refreshes via ${delivery} without replaying its write`, async ({
    page,
    projectApi,
  }) => {
    projectApi.conversationType = "polis";
    projectApi.mappingReportParticipants = 2;
    projectApi.conversationTranslation = {
      sourceVersion: firstVersion,
      mode: "original",
      status: "not_requested",
    };
    let writes = 0;
    await page.route(`**${translationPath}`, (route) => {
      writes++;
      return route.fulfill({
        json: {
          status: "pending",
        } satisfies PostApiV1ParticipantTranslationRequestResponse,
      });
    });
    await page.goto("/fr/activity/activity?tab=analysis");
    await page
      .getByRole("button", { name: fr.polis_controls_pause, exact: true })
      .click();
    const header = page.getByRole("main").locator("header").first();
    await expect(
      header.getByRole("heading", { name: "Neighbourhood notebook" }),
    ).toBeVisible();
    await expect
      .poll(() => [...projectApi.streams.values()])
      .toEqual([["conversation:activity"]]);
    expect(writes).toBe(0);
    await header
      .getByRole("button", {
        name: fr.participant_translation_show_translation,
      })
      .click();
    await expect
      .poll(() => [...projectApi.streams.values()], { intervals: [20] })
      .toEqual([
        ["conversation:activity"],
        ["translation:conversation:activity:target:fr"],
      ]);
    const completed = {
      sourceVersion: firstVersion,
      mode: "original",
      status: "completed",
      alternate: { title: "Carnet du quartier" },
    } satisfies NonNullable<ProjectApi["conversationTranslation"]>;
    if (delivery === "reconnect") {
      // Keep other in-flight reads pending until the browser has actually
      // reconnected; otherwise they can see completion before the resume.
      projectApi.onStreamConnected = () => {
        projectApi.conversationTranslation = completed;
        projectApi.onStreamConnected = undefined;
      };
    } else {
      projectApi.conversationTranslation = completed;
    }
    const connectionsBeforeDelivery = projectApi.streamConnections;
    for (const [stream, topics] of projectApi.streams) {
      if (!topics.includes("translation:conversation:activity:target:fr"))
        continue;
      if (delivery === "reconnect") stream.end();
      else
        stream.write(
          `event: content_translation_updated\ndata: ${JSON.stringify({
            subject: {
              kind: "conversation",
              conversationSlugId: "activity",
              sourceVersion: firstVersion,
            },
            status: "completed",
            targetLanguageCode: "fr",
            timestamp: Date.now(),
          })}\n\n`,
        );
    }
    await expect(
      header.getByRole("heading", { name: "Carnet du quartier" }),
    ).toBeVisible();
    expect(writes).toBe(1);
    await expect
      .poll(() => [...projectApi.streams.values()])
      .toEqual([["conversation:activity"]]);
    expect(projectApi.streamConnections - connectionsBeforeDelivery).toBe(
      delivery === "event" ? 0 : 1,
    );
    await expect(
      page.getByRole("button", {
        name: fr.polis_controls_live_label,
        exact: true,
      }),
    ).toBeVisible();
  });
}

test("a terminal stream failure recovers and rechecks activity settings", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  await page.route(
    "**/api/v1/realtime/stream?**",
    (route) => {
      projectApi.conversationClosed = true;
      return route.fulfill({
        status: 503,
        headers: { "Access-Control-Allow-Origin": "*" },
      });
    },
    { times: 1 },
  );
  await page.goto("/activity/activity");
  await expect.poll(() => projectApi.streams.size).toBe(1);
  await expect(page.getByRole("main").locator("header").first()).toContainText(
    en.conversation_status_closed,
  );
});

test("pending activity and project translations recover without a local write", async ({
  page,
  projectApi,
}) => {
  projectApi.singleCard = true;
  const pending = {
    sourceVersion: firstVersion,
    mode: "original",
    status: "pending",
  } as const;
  projectApi.projectTranslation = pending;
  projectApi.cardTranslation = pending;
  let writes = 0;
  await page.route(`**${translationPath}`, (route) => {
    writes++;
    return route.abort();
  });
  await page.goto(`/fr/project/${listedAddress}`);
  await expect
    .poll(() => [...projectApi.streams.values()].flat().sort())
    .toEqual([
      "project:0581fb22-f0a0-4790-9722-28a77c118851",
      "translation:conversation:activity:target:fr",
    ]);
  projectApi.projectTranslation = {
    ...pending,
    mode: "translated",
    status: "completed",
    alternate: { title: "Local project" },
  };
  projectApi.cardTranslation = {
    ...pending,
    mode: "translated",
    status: "completed",
    alternate: { title: "Local card" },
  };
  const main = page.getByRole("main");
  await expect(
    main.getByRole("button", {
      name: fr.participant_translation_show_original,
    }),
  ).toHaveCount(2);
  expect(writes).toBe(0);
});

const mappingSubject = {
  kind: "opinion",
  conversationSlugId: "activity",
  opinionSlugId: "statement",
  sourceVersion: firstVersion,
} as const;

function mappingTranslation(
  translated?: string,
): PostApiV1ContentTranslationRequestResponse {
  return {
    success: true,
    subject: mappingSubject,
    content: {
      kind: "translatable",
      sourceVersion: firstVersion,
      initialMode: "original",
      translation: {
        status: translated ? "completed" : "pending",
        targetLanguageCode: "fr",
        sourceLanguage: {
          kind: "recognized",
          languageCode: "en",
          label: "Anglais",
        },
      },
      variants: {
        original: { content: "More parks" },
        translated: translated ? { content: translated } : undefined,
      },
    },
  };
}

test("Mapping Analysis shares a requested translation with the guest's cards and search until revoked", async ({
  page,
  projectApi,
}) => {
  projectApi.allowSignedRead = true;
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 2;
  projectApi.mappingTranslationEnabled = true;
  projectApi.mappingStatement = "More parks";
  await provisionExistingDevice(page);
  await mockSession({
    page,
    session: { kind: "guest", userId: signedInSession.userId },
  });
  const translated = "Plus de parcs";
  let writes = 0;
  let reads = 0;
  let complete = false;
  await page.route("**/content-translation/request", (route) => {
    const { requestMode } = z
      .object({
        requestMode: z.enum(["queue_if_missing", "read_existing"]),
        targetLanguageCode: z.literal("fr"),
      })
      .parse(route.request().postDataJSON());
    if (requestMode === "queue_if_missing") writes++;
    else reads++;
    return route.fulfill({
      json: mappingTranslation(complete ? translated : undefined),
    });
  });
  await page.goto("/fr/activity/activity?tab=analysis&view=approved");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: /More parks/ }).click();
  const dialog = page.getByRole("dialog", {
    name: fr.polis_analysis_opinion_title,
  });
  await dialog
    .getByRole("button", { name: fr.participant_translation_show_translation })
    .click();
  const topic = "translation:conversation:activity:target:fr";
  await expect
    .poll(() => [...projectApi.streams.values()].flat())
    .toContain(topic);
  await expect(
    dialog.getByText(fr.participant_translation_translating),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", {
      name: fr.participant_translation_show_translation,
    }),
  ).toBeDisabled();
  complete = true;
  for (const [stream, topics] of projectApi.streams)
    if (topics.includes(topic))
      stream.write(
        `event: content_translation_updated\ndata: ${JSON.stringify({
          subject: mappingSubject,
          status: "completed",
          targetLanguageCode: "fr",
          timestamp: Date.now(),
        })}\n\n`,
      );
  await expect(dialog.getByText(translated)).toBeVisible();
  const completedReads = reads;
  await dialog
    .getByRole("button", {
      name: fr.participant_translation_show_original,
    })
    .press("Enter");
  await expect(dialog.getByText("More parks")).toBeVisible();
  await dialog
    .getByRole("button", {
      name: fr.participant_translation_show_translation,
    })
    .press("Space");
  await expect(dialog.getByText(translated)).toBeVisible();
  expect(reads).toBe(completedReads);
  await page.keyboard.press("Escape");
  await expect(
    main.getByRole("button", { name: /Plus de parcs/ }),
  ).toBeFocused();
  await main
    .getByRole("button", {
      name: fr.prioritization_analysis_statements,
      exact: true,
    })
    .click();
  const search = main.getByRole("searchbox");
  await search.fill("parcs");
  await expect(main.getByText(translated)).toBeVisible();
  await main
    .getByRole("button", { name: fr.polis_controls_pause, exact: true })
    .click();
  projectApi.mappingTranslationEnabled = false;
  await main.getByRole("button", { name: fr.refresh, exact: true }).click();
  await expect(main.getByText(translated)).toHaveCount(0);
  await search.clear();
  await expect(main.getByText("More parks")).toBeVisible();
  await expect(
    main.getByRole("button", {
      name: fr.polis_controls_live_label,
      exact: true,
    }),
  ).toBeVisible();
  expect(writes).toBe(1);
});

test("redaction retires inactive Mapping Analysis even if the next report read fails", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 2;
  projectApi.mappingStatement = "Removed before returning";
  await page.goto("/activity/activity?tab=analysis&view=statements");
  const main = page.getByRole("main");
  const text = main.getByText(projectApi.mappingStatement, { exact: true });
  await expect(text).toBeVisible();
  await main
    .getByRole("link", {
      name: en.prioritization_analysis_statements,
      exact: true,
    })
    .click();
  await expect(text).toHaveCount(0);
  await page.route(`**${mappingReportPath}`, (route) =>
    route.fulfill({ status: 503 }),
  );
  const reread = page.waitForRequest("**/conversation/page/fetch");
  for (const stream of projectApi.streams.keys())
    stream.write(
      `event: opinion_redacted\ndata: ${JSON.stringify({
        conversationSlugId: "activity",
        opinions: [{ opinionSlugId: "statement", action: "redact" }],
        timestamp: Date.now(),
      })}\n\n`,
    );
  await reread;
  await main
    .getByRole("link", { name: en.draft_preview_analysis, exact: true })
    .click();
  await expect(
    main.getByText(en.participant_conversation_load_error).first(),
  ).toBeVisible();
  await expect(text).toHaveCount(0);
});

test("Back cannot restore a redacted Mapping statement after leaving the activity", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 2;
  projectApi.mappingStatement = "Removed while away";
  const activity = `${brandedActivity}?tab=analysis&view=statements`;
  await page.goto(activity);
  const main = page.getByRole("main");
  const text = main.getByText(projectApi.mappingStatement, { exact: true });
  await expect(text).toBeVisible();
  const topics = () => [...projectApi.streams.values()].flat();
  await expect.poll(topics).toContain("conversation:activity");
  await openLink({ page, href: `/project/${listedAddress}` });
  await expect.poll(topics).not.toContain("conversation:activity");

  projectApi.mappingStatement = "Current public statement";
  projectApi.holdStreamReady = true;
  await page.route(`**${mappingReportPath}`, (route) =>
    route.fulfill({ status: 503 }),
  );
  await page.goBack();
  await expect(page).toHaveURL(activity);
  await expect(
    main.getByText(en.participant_conversation_load_error).first(),
  ).toBeVisible();
  await expect(text).toHaveCount(0);
  await page.unroute(`**${mappingReportPath}`);
  await main.getByRole("button", { name: en.auth_retry, exact: true }).click();
  await expect(
    main.getByText(projectApi.mappingStatement, { exact: true }),
  ).toBeVisible();
});

function mappingStatement({
  opinionSlugId,
  text,
}: {
  opinionSlugId: string;
  text: string;
}): PostApiV1OpinionFetchPageResponse["items"][number] {
  return {
    opinionSlugId,
    createdAt: "2026-01-08T12:00:00.000Z",
    updatedAt: "2026-01-08T12:00:00.000Z",
    opinion: text,
    sourceLanguageCode: null,
    numParticipants: 10,
    numAgrees: 7,
    numDisagrees: 3,
    numPasses: 0,
    username: "gardener",
    isSeed: false,
    moderation: { status: "unmoderated" },
    displayContent: {
      sourceVersion: firstVersion,
      status: "available",
      mode: "original",
      translationControl: null,
      content: { content: text },
    },
  };
}

async function mockOpinionTarget({
  page,
  opinion,
  isOwn = false,
}: {
  page: Page;
  opinion: PostApiV1OpinionFetchPageResponse["items"][number];
  isOwn?: boolean;
}) {
  await page.route("**/opinion/fetch-by-slug-id-list", (route) =>
    route.fulfill({
      json: [{ opinion, conversationSlugId: "activity", isOwn }],
    }),
  );
}

test("Mapping shows the threshold finding when no statement divides groups", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 2;
  projectApi.mappingStatement = "Plant more trees";
  await openInteractivePage({
    page,
    path: "/activity/activity?tab=analysis&view=divisive",
  });
  await expect(
    page.getByText(en.polis_analysis_threshold_divisive),
  ).toBeVisible();
});

test("Mapping search finds statements below the threshold without changing the reveal state", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 2;
  projectApi.mappingStatement = "Plant more trees";
  await openInteractivePage({
    page,
    path: "/activity/activity?tab=analysis&view=rejected",
  });
  const main = page.getByRole("main");
  const finding = main.getByText(en.polis_analysis_threshold_empty);
  const divider = main.getByText(en.polis_analysis_lower_ranked);
  const row = main.getByRole("button", { name: /Plant more trees/ });
  const reveal = main.getByRole("button", {
    name: en.polis_analysis_load_statements.replace("{count}", "1"),
  });
  const search = main.getByRole("searchbox");
  await expect(finding).toBeVisible();
  await expect(row).toHaveCount(0);
  await search.fill("trees");
  await expect(row).toBeVisible();
  await expect(divider).toBeVisible();
  await expect(finding).toHaveCount(0);
  await expect(reveal).toHaveCount(0);
  await search.clear();
  await expect(row).toHaveCount(0);
  await reveal.press("Enter");
  const dialog = page.getByRole("dialog", {
    name: en.polis_analysis_lower_ranked,
  });
  await expect(dialog.getByText(en.polis_analysis_reveal_help)).toBeVisible();
  await dialog.getByRole("button", { name: en.project_create_cancel }).click();
  await expect(reveal).toBeFocused();
  await expect(row).toHaveCount(0);
  await reveal.press("Enter");
  await dialog
    .getByRole("button", {
      name: en.polis_analysis_load_statements.replace("{count}", "1"),
    })
    .press("Enter");
  await expect(row).toBeFocused();
  await expect(finding).toBeVisible();
  await expect(divider).toBeVisible();
  await expect(row).toBeVisible();
  await search.fill("unmatched");
  await expect(main.getByText(en.analysis_list_empty)).toBeVisible();
  await search.clear();
  await expect(row).toBeVisible();
});

test("Mapping Analysis keeps reporting in one dialog and links to the author's controls", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.allowSignedRead = true;
  projectApi.mappingReportParticipants = 2;
  projectApi.mappingStatement = "Plant more trees";
  await provisionSignedInDevice(page);
  const opinion = mappingStatement({
    opinionSlugId: "statement",
    text: projectApi.mappingStatement,
  });
  opinion.management = {
    editing: { allowed: true },
    canDelete: true,
    canModerate: false,
  };
  await mockOpinionTarget({ page, opinion, isOwn: true });
  await page.route("**/opinion/fetch-page", (route) =>
    route.fulfill({ json: { items: [], nextCursor: null } }),
  );
  await page.route("**/participant/mapping/votes", (route) =>
    route.fulfill({ json: [] }),
  );
  const submit = "**/abuse-report/submit";
  let writes = 0;
  await page.route(submit, (route) => {
    writes++;
    return route.abort();
  });
  const outcome = "**/abuse-report/outcome";
  await page.route(outcome, (route) =>
    route.fulfill({ json: { status: "unconfirmed" } }),
  );
  const analysis = `${brandedActivity}?tab=analysis&view=approved`;
  await openInteractivePage({ page, path: analysis });
  const row = page.getByRole("button", { name: /Plant more trees/ });
  await row.click();
  const dialog = page.getByRole("dialog");
  const trigger = dialog.getByRole("button", { name: en.abuse_actions });
  await trigger.press("Enter");
  const items = dialog.getByRole("menuitem");
  await expect(items).toHaveText([
    en.polis_analysis_view_original_opinion,
    en.project_workspace_copy_link,
    en.participant_statement_report,
  ]);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await dialog
    .getByRole("menuitem", { name: en.project_workspace_copy_link })
    .click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(new URL(`${brandedActivity}?opinion=statement`, page.url()).href);
  await expect(trigger).toBeFocused();
  await trigger.press("Enter");
  await items.last().click();
  await expect(dialog).toHaveAccessibleName(en.participant_statement_report);
  await dialog.getByRole("combobox", { name: en.abuse_reason }).click();
  await page.getByRole("option", { name: en.abuse_spam }).click();
  const submitted = page.waitForRequest(submit);
  const checked = page.waitForRequest(outcome);
  await dialog.getByRole("button", { name: en.abuse_send }).click();
  const { reportSlugId } = z
    .object({ reportSlugId: z.uuid() })
    .parse((await submitted).postDataJSON());
  expect((await checked).postDataJSON()).toEqual({ reportSlugId });
  await expect(
    dialog.getByText(en.participant_statement_report_unconfirmed),
  ).toBeVisible();
  await page.route(outcome, (route) =>
    route.fulfill({
      json: {
        status: "received",
        receipt: {
          reportSlugId,
          kind: "opinion",
          reason: "spam",
          createdAt: "2026-01-08T12:00:00Z",
          siteStatus: "received",
        },
      },
    }),
  );
  await dialog
    .getByRole("button", { name: en.project_create_check_again })
    .click();
  await expect(dialog.getByText(en.abuse_sent)).toBeVisible();
  expect(writes).toBe(1);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  const target = page.locator("[data-linked-opinion]");
  for (let visit = 0; visit < 2; visit++) {
    if (visit) {
      await page.goBack();
      await expect(page).toHaveURL(analysis);
      await row.click();
    }
    await trigger.press("Enter");
    await expect(items.first()).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`${brandedActivity}?opinion=statement`);
    await expect(dialog).toHaveCount(0);
    await expect(target).toBeFocused();
    await expect(target).toBeInViewport();
  }
  await target.getByRole("button", { name: en.abuse_actions }).click();
  await expect(
    page.getByRole("menuitem", { name: en.authoring_edit_statement }),
  ).toBeVisible();
  await expect(
    page.getByRole("menuitem", { name: en.authoring_delete_statement }),
  ).toBeVisible();
});

test("a live edit can remove a Mapping result from search without discarding the open report", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.allowSignedRead = true;
  projectApi.mappingReportParticipants = 2;
  projectApi.mappingStatement = "More parks";
  projectApi.mappingTranslationEnabled = true;
  await provisionSignedInDevice(page);
  await page.route("**/content-translation/request", (route) =>
    route.fulfill({ json: mappingTranslation("Plus de parcs") }),
  );
  await openInteractivePage({
    page,
    path: "/fr/activity/activity?tab=analysis&view=approved",
  });
  await page.getByRole("button", { name: /More parks/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: fr.participant_translation_show_translation })
    .click();
  await expect(dialog.getByText("Plus de parcs")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("main").getByRole("searchbox").fill("parcs");
  await page.getByRole("button", { name: /Plus de parcs/ }).click();
  await dialog.getByRole("button", { name: fr.abuse_actions }).click();
  await dialog
    .getByRole("menuitem", { name: fr.participant_statement_report })
    .click();
  await dialog.getByRole("combobox", { name: fr.abuse_reason }).click();
  await page.getByRole("option", { name: fr.abuse_spam }).click();
  await dialog.getByRole("textbox").fill("Repeated message");
  await expect.poll(() => projectApi.streams.size).toBeGreaterThan(0);
  projectApi.mappingStatement = "More trees";
  projectApi.mappingStatementVersion = "1b907977-39d3-4dcc-a528-7dfb0e1e0002";
  publishTwoGroupSnapshot(projectApi);
  await expect(page.getByText(fr.analysis_list_empty)).toBeAttached();
  await expect(dialog.getByRole("textbox")).toHaveValue("Repeated message");
  const submit = "**/abuse-report/submit";
  await page.route(submit, (route) => route.fulfill({ status: 409 }));
  const submitted = page.waitForRequest(submit);
  await dialog.getByRole("button", { name: fr.abuse_send }).click();
  expect((await submitted).postDataJSON()).toMatchObject({
    target: mappingSubject,
    displayedText: "Plus de parcs",
    explanation: "Repeated message",
  });
  await expect(dialog.getByRole("alert")).toHaveText(fr.abuse_changed);
  await page.keyboard.press("Escape");
  await expect(dialog.getByText("More trees")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("heading", {
      name: fr.polis_analysis_approved_heading.replaceAll("**", ""),
    }),
  ).toBeFocused();
});

test("a mobile guest leaves the Mapping reader before report sign-in", async ({
  page,
  projectApi,
}) => {
  await page.setViewportSize({ width: 360, height: 720 });
  projectApi.conversationType = "polis";
  projectApi.allowSignedRead = true;
  projectApi.mappingReportParticipants = 2;
  projectApi.mappingStatement = "More parks";
  await mockSession({
    page,
    session: { kind: "guest", userId: signedInSession.userId },
  });
  await openInteractivePage({
    page,
    path: "/ar/activity/activity?tab=analysis&view=approved",
  });
  const row = page.getByRole("button", { name: /More parks/ });
  await row.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: ar.abuse_actions }).click();
  await expect(
    dialog.getByRole("menuitem", {
      name: ar.polis_analysis_view_original_opinion,
    }),
  ).toHaveAttribute("href", "/ar/activity/activity?opinion=statement");
  await dialog
    .getByRole("menuitem", { name: ar.participant_statement_report })
    .click();
  await expect(dialog).toHaveAccessibleName(ar.participant_statement_report);
  await expect(dialog.getByText(ar.abuse_facilitator_help)).toBeVisible();
  const sessionCheck = "**/api/v1/auth/session";
  const release = Promise.withResolvers<undefined>();
  await page.route(sessionCheck, async (route) => {
    await release.promise;
    await route.fallback();
  });
  const started = page.waitForRequest(sessionCheck);
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true })),
  );
  await started;
  await dialog.getByRole("button", { name: ar.app_account_link_guest }).click();
  await expect(dialog).toHaveAccessibleName(ar.polis_analysis_opinion_title);
  await page.keyboard.press("Escape");
  await row.click();
  const finished = page.waitForResponse(sessionCheck);
  release.resolve(undefined);
  await finished;
  await dialog.getByRole("button", { name: ar.abuse_actions }).click();
  await dialog
    .getByRole("menuitem", { name: ar.participant_statement_report })
    .click();
  await dialog.getByRole("button", { name: ar.app_account_link_guest }).click();
  await expect(dialog).toHaveAccessibleName(ar.app_account_link_guest);
  await expect(page.locator('[role="dialog"]')).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
});

test("a Mapping link opens the matching Discover card in place and keeps it through voting and Analysis", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.allowSignedRead = true;
  projectApi.mappingReportParticipants = 2;
  await provisionSignedInDevice(page);
  const opinion = mappingStatement({
    opinionSlugId: "trees",
    text: "Plant more trees",
  });
  const items = [
    mappingStatement({ opinionSlugId: "buses", text: "Run more buses" }),
    ...Array.from({ length: 5 }, (_, index) =>
      mappingStatement({
        opinionSlugId: `other${String(index)}`,
        text: `Other statement ${String(index)}`,
      }),
    ),
    opinion,
  ];
  await mockOpinionTarget({ page, opinion });
  await page.route("**/opinion/fetch-page", (route) =>
    route.fulfill({ json: { items, nextCursor: null } }),
  );
  await page.route("**/participant/mapping/votes", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/participant/onboarding/status", (route) =>
    route.fulfill({ json: { status: "ready" } }),
  );
  await page.route("**/vote/cast", (route) =>
    route.fulfill({ json: { success: true } }),
  );
  await openInteractivePage({ page, path: `${brandedActivity}?opinion=trees` });
  const target = page.locator("[data-linked-opinion]");
  await expect(target).toContainText(opinion.opinion);
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
  await expect(page.getByText(opinion.opinion, { exact: true })).toHaveCount(1);
  await expect(page.getByRole("radiogroup").first()).toHaveAccessibleName(
    "Run more buses",
  );
  const cast = page.waitForRequest("**/vote/cast");
  await target
    .getByRole("radio", { name: en.authoring_agree, exact: true })
    .click();
  expect((await cast).postDataJSON()).toMatchObject({
    opinionSlugId: "trees",
    chosenOption: "agree",
  });
  await expect(
    target.getByRole("radio", { checked: true }),
  ).toHaveAccessibleName(en.authoring_agree);
  await page
    .getByRole("link", { name: en.draft_preview_analysis, exact: true })
    .click();
  await expect(target).toBeHidden();
  await page
    .getByRole("link", {
      name: en.prioritization_analysis_statements,
      exact: true,
    })
    .click();
  await expect(target).toBeVisible();
  await page.getByRole("combobox", { name: en.polis_filter_title }).click();
  await page.getByRole("option", { name: en.polis_filter_new }).click();
  await expect(target).toHaveCount(0);
});

test("Mapping keeps keyboard focus on the statement through dialogs and live removal", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.allowSignedRead = true;
  await provisionSignedInDevice(page);
  const opinion = mappingStatement({
    opinionSlugId: "trees",
    text: "Plant more trees",
  });
  opinion.management = {
    editing: { allowed: true },
    canDelete: true,
    canModerate: false,
  };
  await page.route("**/opinion/fetch-page", (route) =>
    route.fulfill({ json: { items: [opinion], nextCursor: null } }),
  );
  await page.route("**/participant/mapping/votes", (route) =>
    route.fulfill({ json: [] }),
  );
  await openInteractivePage({ page, path: "/activity/activity" });
  const statements = page.getByRole("region", {
    name: en.participant_mapping_opinions_heading,
  });
  const trigger = statements.getByRole("button", { name: en.abuse_actions });
  await expect(trigger).toBeVisible();
  for (const name of [
    en.authoring_edit_statement,
    en.authoring_delete_statement,
  ])
    await expect(statements.getByRole("button", { name })).toHaveCount(0);
  await trigger.press("Enter");
  const actions = page.getByRole("menuitem");
  await expect(actions).toHaveText([
    en.authoring_edit_statement,
    en.project_workspace_copy_link,
    en.participant_statement_report,
    en.authoring_delete_statement,
  ]);
  await expect(actions.first()).toBeFocused();
  await page.keyboard.press("Enter");
  const editor = page.getByRole("dialog", {
    name: en.authoring_edit_statement,
  });
  await expect(editor.getByRole("textbox")).toContainText(opinion.opinion);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.press("Enter");
  await expect(actions.first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(actions.last()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("dialog", { name: en.participant_statement_delete_confirm }),
  ).toContainText(opinion.opinion);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();

  await expect.poll(() => getActivityStreams(projectApi)).toHaveLength(1);
  await trigger.press("Enter");
  await expect(actions.first()).toBeFocused();
  for (const stream of getActivityStreams(projectApi))
    stream.write(
      `event: opinion_redacted\ndata: ${JSON.stringify({
        conversationSlugId: "activity",
        opinions: [{ opinionSlugId: opinion.opinionSlugId, action: "redact" }],
        timestamp: Date.now(),
      })}\n\n`,
    );
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(statements.locator(":focus")).toContainText(
    en.statement_deleted,
  );
});

test("a missing Mapping link shows a notice and keeps other statements votable", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  await page.route("**/opinion/fetch-by-slug-id-list", (route) =>
    route.fulfill({ status: 404 }),
  );
  await page.route("**/opinion/fetch-page", (route) =>
    route.fulfill({
      json: {
        items: [
          mappingStatement({ opinionSlugId: "trees", text: "Stale statement" }),
          mappingStatement({ opinionSlugId: "buses", text: "Run more buses" }),
        ],
        nextCursor: null,
      },
    }),
  );
  await openInteractivePage({ page, path: `${brandedActivity}?opinion=trees` });
  await expect(
    page.getByText(en.participant_statement_unavailable),
  ).toBeInViewport();
  await expect(page.getByRole("radiogroup")).toHaveAccessibleName(
    "Run more buses",
  );
  await expect(page.getByText("Stale statement")).toHaveCount(0);
});

test("a moved Mapping link opens Moderation history without vote controls", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  const opinion = mappingStatement({
    opinionSlugId: "trees",
    text: "Plant more trees",
  });
  opinion.moderation = {
    status: "moderated",
    action: "move",
    reason: "off_topic",
    explanation: "This belongs in the parks activity.",
    createdAt: opinion.createdAt,
    updatedAt: opinion.updatedAt,
  };
  await mockOpinionTarget({ page, opinion });
  await page.route("**/opinion/fetch-page", (route) =>
    route.fulfill({ json: { items: [], nextCursor: null } }),
  );
  await page.route("**/participant/feedback", (route) =>
    route.fulfill({ json: { items: [{ kind: "opinion", opinion }] } }),
  );
  await openInteractivePage({
    page,
    path: "/activity/activity?opinion=trees",
  });
  await expect(
    page.getByRole("combobox", { name: en.polis_filter_title }),
  ).toContainText(en.moderation_history);
  await expect(
    page.getByText(opinion.opinion, { exact: true }),
  ).toBeInViewport();
  await expect(page.getByText(opinion.moderation.explanation)).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
});

for (const closed of [false, true]) {
  test(`clearing a Mapping vote ${closed ? "after closing" : "while open"} leaves other votes selected`, async ({
    page,
    projectApi,
  }) => {
    projectApi.conversationType = "polis";
    projectApi.conversationClosed = closed;
    projectApi.allowSignedRead = true;
    if (!closed) projectApi.participationRestriction = "all";
    const historyReads: string[] = [];
    page.on("request", (request) => {
      const { pathname } = new URL(request.url());
      if (/\/participant\/mapping\/(ballot|votes)$/.test(pathname))
        historyReads.push(pathname);
    });
    await provisionSignedInDevice(page);
    const items: PostApiV1OpinionFetchPageResponse["items"] = [
      {
        ...mappingStatement({
          opinionSlugId: "trees",
          text: "Plant more trees",
        }),
        viewerVote: "agree",
      },
      {
        ...mappingStatement({ opinionSlugId: "buses", text: "Run more buses" }),
        viewerVote: "disagree",
      },
    ];
    await page.route("**/opinion/fetch-page", (route) =>
      route.fulfill({ json: { items, nextCursor: null } }),
    );
    await page.route("**/participant/onboarding/status", (route) =>
      route.fulfill({ status: 403 }),
    );
    const writes: unknown[] = [];
    await page.route("**/vote/withdraw/status", (route) =>
      route.fulfill({ json: { available: true, closeEpoch: firstVersion } }),
    );
    await page.route(closed ? "**/vote/withdraw" : "**/vote/cast", (route) => {
      writes.push(route.request().postDataJSON());
      if (closed) delete items[0].viewerVote;
      return route.fulfill({ json: { success: true } });
    });
    await openInteractivePage({ page, path: "/activity/activity" });
    const agree = page
      .getByRole("radio", { name: en.authoring_agree, exact: true })
      .first();
    const disagree = page
      .getByRole("radio", { name: en.authoring_disagree, exact: true })
      .last();
    await expect(agree).toBeChecked();
    await expect(agree).toBeEnabled();
    await expect(disagree).toBeChecked();
    expect(historyReads).toEqual([]);
    await expect(
      page.getByRole("button", {
        name: en.participant_qv_withdraw,
        exact: true,
      }),
    ).toHaveCount(0);
    await agree.press("Space");
    const dialog = page.getByRole("dialog", {
      name: en.participant_mapping_withdraw_title,
    });
    await dialog
      .getByRole("button", { name: en.project_create_cancel })
      .click();
    await expect(agree).toBeChecked();
    await expect(agree).toBeFocused();
    expect(writes).toHaveLength(0);
    await agree.click();
    await dialog.getByRole("button", { name: en.auth_confirm }).click();
    await expect(agree).toBeDisabled();
    await expect(agree).not.toBeChecked();
    await expect(disagree).toBeChecked();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toMatchObject(
      closed
        ? { target: { kind: "mapping", opinionSlugId: "trees" } }
        : { chosenOption: "cancel", opinionSlugId: "trees" },
    );
  });
}

async function mockParticipantWorkspace(page: Page) {
  await mockQuietWorkspace(page);
  await mockEmptyProjectList(page);
  await page.route("**/participant/history/record", (route) =>
    route.fulfill({
      json: {
        confirmed: true,
      } satisfies PostApiV1ParticipantHistoryRecordResponse,
    }),
  );
}

async function prepareMappingCards({
  page,
  projectApi,
}: {
  page: Page;
  projectApi: ProjectApi;
}) {
  projectApi.conversationType = "polis";
  projectApi.votingPresentation = "one_at_a_time";
  projectApi.allowSignedRead = true;
  const statements = [
    mappingStatement({ opinionSlugId: "trees", text: "Plant more trees" }),
    mappingStatement({ opinionSlugId: "buses", text: "Run more buses" }),
  ];
  await page.route("**/participant/mapping/ballot", (route) =>
    route.fulfill({
      json: { totalCount: statements.length, votedCount: 0, votes: [] },
    }),
  );
  await page.route("**/participant/mapping/turn", (route) => {
    const { excludedOpinionSlugIds } = z
      .object({ excludedOpinionSlugIds: z.array(z.string()).optional() })
      .parse(route.request().postDataJSON());
    const remaining = statements.filter(
      (item) => !excludedOpinionSlugIds?.includes(item.opinionSlugId),
    );
    const opinion = remaining.at(0);
    const json: PostApiV1ConversationParticipantMappingTurnResponse = opinion
      ? { status: "ready", opinion }
      : { status: "caught_up" };
    return route.fulfill({ json });
  });
  await page.route("**/participant/onboarding/status", (route) =>
    route.fulfill({ json: { status: "ready" } }),
  );
}

if (process.env.PROFILE_READS === "1") {
  test("profile reads: Mapping voting turns", async ({ page, projectApi }) => {
    await prepareMappingCards({ page, projectApi });
    await provisionSignedInDevice(page);
    await mockParticipantWorkspace(page);
    await mockMappingCounts({ page, opinionCount: 2, participantCount: 3 });
    const votes: PostApiV1ConversationParticipantMappingVotesResponse = [];
    const checked = new Set<string>();
    await page.route("**/participant/mapping/votes", async (route) => {
      const { opinionSlugIds } = z
        .object({ opinionSlugIds: z.array(z.string()).min(1).max(100) })
        .parse(route.request().postDataJSON());
      const saved = votes.filter((vote) =>
        opinionSlugIds.includes(vote.opinionSlugId),
      );
      await route.fulfill({ json: saved });
      for (const vote of saved) checked.add(vote.opinionSlugId);
    });
    await page.route("**/vote/cast", (route) => {
      const { opinionSlugId, sourceVersion, chosenOption } = z
        .object({
          opinionSlugId: z.string(),
          sourceVersion: z.uuid(),
          chosenOption: z.literal("agree"),
        })
        .parse(route.request().postDataJSON());
      votes.push({ opinionSlugId, sourceVersion, votingAction: chosenOption });
      return route.fulfill({ json: { success: true } });
    });
    await openInteractivePage({ page, path: "/activity/activity" });
    await expect(page.getByText("Plant more trees")).toBeVisible();
    await observeApi({
      page,
      phase: "mapping/two-votes",
      async run() {
        const agree = page.getByRole("radio", {
          name: en.authoring_agree,
          exact: true,
        });
        await agree.click();
        await expect(page.getByText("Run more buses")).toBeVisible();
        await agree.click();
        await expect(page.getByText(en.mapping_preview_complete)).toBeVisible();
        await expect.poll(() => checked.size).toBe(2);
      },
    });
    expect(votes.map(({ opinionSlugId }) => opinionSlugId).sort()).toEqual([
      "buses",
      "trees",
    ]);
  });
}

test("saving spoken languages updates the current and previous Mapping turns in place", async ({
  page,
  projectApi,
}) => {
  await prepareMappingCards({ page, projectApi });
  await provisionSignedInDevice(page);
  await page.route("**/participant/mapping/votes", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/user/language-preferences/get", (route) =>
    route.fulfill({ json: { displayLanguage: "en", spokenLanguages: ["en"] } }),
  );
  await page.route("**/user/language-preferences/update", (route) => {
    expect(route.request().postDataJSON()).toEqual({
      spokenLanguages: ["en", "fr"],
    });
    return route.fulfill({ json: { success: true } });
  });
  const trees = "Planter plus d’arbres";
  const buses = "Plus de bus";
  await page.route("**/opinion/fetch-by-slug-id-list", (route) => {
    const request = route.request();
    expect(request.headers()["x-agora-display-language-source"]).toBe(
      "request",
    );
    const {
      opinionSlugIdList: [opinionSlugId],
    } = z
      .object({
        opinionSlugIdList: z.tuple([z.enum(["trees", "buses"])]),
      })
      .parse(request.postDataJSON());
    const opinion = mappingStatement({
      opinionSlugId,
      text: opinionSlugId === "trees" ? trees : buses,
    });
    return route.fulfill({
      json: [{ opinion, conversationSlugId: "activity", isOwn: false }],
    });
  });
  await openInteractivePage({ page, path: "/activity/activity" });
  await expect(page.getByText("Plant more trees")).toBeVisible();
  await page
    .getByRole("button", { name: en.authoring_next, exact: true })
    .click();
  await expect(page.getByText("Run more buses")).toBeVisible();
  await page.getByRole("button", { name: en.app_account_menu }).click();
  await page
    .getByRole("menuitem", { name: en.settings_account_details })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: en.language_label, exact: true })
    .click();
  await dialog
    .getByRole("combobox", { name: en.settings_spoken_languages })
    .click();
  await page.getByRole("option", { name: "French", exact: true }).click();
  await page.keyboard.press("Escape");
  await dialog
    .getByRole("button", { name: en.conversation_settings_save })
    .click();
  await expect(
    dialog.getByText(en.settings_spoken_languages_saved),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText(buses)).toBeVisible();
  await page
    .getByRole("button", { name: en.authoring_previous, exact: true })
    .click();
  await expect(page.getByText(trees)).toBeVisible();
});

test("live edits and deletion keep the same Mapping turn until Next", async ({
  page,
  projectApi,
}) => {
  await prepareMappingCards({ page, projectApi });
  const edited = mappingStatement({
    opinionSlugId: "trees",
    text: "Plant more native trees",
  });
  edited.isEdited = true;
  edited.displayContent.sourceVersion = "1b907977-39d3-4dcc-a528-7dfb0e1e0003";
  await mockOpinionTarget({ page, opinion: edited });
  await openInteractivePage({ page, path: "/activity/activity" });
  await expect(page.getByText("Plant more trees")).toBeVisible();
  await expect.poll(() => projectApi.streams.size).toBe(1);
  for (const stream of projectApi.streams.keys())
    stream.write(
      `event: opinion_source_changed\ndata: ${JSON.stringify({
        conversationSlugId: "activity",
        opinionSlugId: "trees",
        previousSourceVersion: firstVersion,
        sourceVersion: edited.displayContent.sourceVersion,
        timestamp: Date.now(),
      })}\n\n`,
    );
  await expect(page.getByText(edited.opinion)).toBeVisible();
  await expect(
    page.getByText(en.polis_analysis_edited, { exact: true }),
  ).toBeVisible();
  await page.getByRole("radio").first().focus();
  for (const stream of projectApi.streams.keys())
    stream.write(
      `event: opinion_redacted\ndata: ${JSON.stringify({
        conversationSlugId: "activity",
        opinions: [{ opinionSlugId: "trees", action: "redact" }],
        timestamp: Date.now(),
      })}\n\n`,
    );
  await expect(
    page.getByText(en.statement_deleted, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(edited.opinion)).toHaveCount(0);
  await expect(page.getByText(edited.username, { exact: true })).toHaveCount(0);
  const header = page
    .locator("header")
    .filter({ hasText: en.statement_deleted_account });
  await expect(header.locator("time")).toHaveAttribute(
    "datetime",
    edited.createdAt,
  );
  await expect(header.getByText(en.polis_analysis_edited)).toBeVisible();
  await expect(
    page.getByRole("radio", { disabled: true, checked: false }),
  ).toHaveCount(3);
  await page
    .getByRole("button", { name: en.authoring_next, exact: true })
    .click();
  await expect(page.getByText("Run more buses")).toBeVisible();
});

test("an edit retry never restores retired wording or an unlinked author", async ({
  page,
  projectApi,
}) => {
  await prepareMappingCards({ page, projectApi });
  const opinionSlugId = "trees";
  const original = mappingStatement({
    opinionSlugId,
    text: "Plant more trees",
  });
  const updated = mappingStatement({
    opinionSlugId,
    text: "Plant native trees",
  });
  updated.displayContent.sourceVersion = "1b907977-39d3-4dcc-a528-7dfb0e1e0003";
  updated.isEdited = true;
  const release = Promise.withResolvers<undefined>();
  const lookup = "**/opinion/fetch-by-slug-id-list";
  let stale = true;
  await page.route(lookup, async (route) => {
    if (!stale) await release.promise;
    await route.fulfill({
      json: [
        {
          conversationSlugId: "activity",
          isOwn: false,
          opinion: stale ? original : updated,
        },
      ],
    });
  });
  await openInteractivePage({ page, path: "/activity/activity" });
  await expect(page.getByText(original.opinion)).toBeVisible();
  await expect.poll(() => projectApi.streams.size).toBe(1);
  for (const stream of projectApi.streams.keys())
    stream.write(
      `event: opinion_source_changed\ndata: ${JSON.stringify({
        conversationSlugId: "activity",
        opinionSlugId,
        previousSourceVersion: firstVersion,
        sourceVersion: updated.displayContent.sourceVersion,
        timestamp: Date.now(),
      })}\n\n`,
    );
  await expect(
    page.getByText(en.participant_statement_load_error),
  ).toBeVisible();
  await expect(page.getByText(original.opinion)).toHaveCount(0);
  await expect(page.getByRole("radio")).toHaveCount(0);
  stale = false;
  try {
    const reading = page.waitForRequest(lookup);
    await page
      .getByRole("status")
      .filter({ hasText: en.participant_statement_load_error })
      .getByRole("button", { name: en.auth_retry })
      .click();
    await reading;
    const reread = page.waitForRequest("**/conversation/page/fetch");
    for (const stream of projectApi.streams.keys())
      stream.write(
        `event: opinion_redacted\ndata: ${JSON.stringify({
          conversationSlugId: "activity",
          opinions: [{ opinionSlugId, action: "unlink_author" }],
          timestamp: Date.now(),
        })}\n\n`,
      );
    await reread;
  } finally {
    release.resolve(undefined);
  }
  await expect(page.getByText(updated.opinion)).toBeVisible();
  await expect(
    page.getByText(en.statement_deleted_account, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/gardener/)).toHaveCount(0);
});

async function confirmMappingVote(page: Page, choice?: string) {
  const name = choice
    ? en.participant_mapping_change_title.replace("{choice}", choice)
    : en.participant_mapping_withdraw_title;
  await page
    .getByRole("dialog", { name })
    .getByRole("button", { name: en.auth_confirm })
    .click();
}

test("a first Mapping vote updates public counts through rapid corrections and keeps restricted counts hidden", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.allowSignedRead = true;
  await provisionSignedInDevice(page);
  const items = ["trees", "buses"].map((opinionSlugId) => ({
    ...mappingStatement({ opinionSlugId, text: opinionSlugId }),
    numAgrees: 0,
    numDisagrees: 0,
    voteCountsVisible: opinionSlugId === "trees",
  }));
  await page.route("**/opinion/fetch-page", (route) =>
    route.fulfill({ json: { items, nextCursor: null } }),
  );
  await page.route("**/participant/mapping/votes", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/participant/onboarding/status", (route) =>
    route.fulfill({ json: { status: "ready" } }),
  );
  const release = Promise.withResolvers<undefined>();
  const writes: string[] = [];
  await page.route("**/vote/cast", async (route) => {
    writes.push(
      z
        .object({ chosenOption: z.string() })
        .parse(route.request().postDataJSON()).chosenOption,
    );
    await release.promise;
    await route.fulfill({ json: { success: true } });
  });
  await openInteractivePage({ page, path: "/activity/activity" });
  const agree = page.getByRole("radio", {
    name: en.authoring_agree,
    exact: true,
  });
  const tally = page.getByRole("img", { name: /Agree: \d+%/ });
  try {
    await agree.first().click();
    await expect(tally).toHaveAccessibleName(/Agree: 100%/);
    await expect.poll(() => writes).toEqual(["agree"]);
    await page
      .getByRole("radio", { name: en.authoring_disagree, exact: true })
      .first()
      .click();
    await confirmMappingVote(page, en.authoring_disagree);
    await expect(tally).toHaveAccessibleName(/Disagree: 100%/);
    const unsure = page
      .getByRole("radio", { name: en.authoring_unsure, exact: true })
      .first();
    await unsure.click();
    await confirmMappingVote(page, en.authoring_unsure);
    await expect(tally).toHaveAccessibleName(/Unsure: 100%/);
    await expect.poll(() => getActivityStreams(projectApi)).toHaveLength(1);
    for (const stream of getActivityStreams(projectApi))
      stream.write(
        `event: opinion_vote_counts_updated\ndata: ${JSON.stringify({
          conversationSlugId: "activity",
          opinionVoteCounts: [
            {
              opinionSlugId: "trees",
              numParticipants: 1,
              numAgrees: 0,
              numDisagrees: 1,
              numPasses: 0,
            },
          ],
          timestamp: Date.now(),
        })}\n\n`,
      );
    await expect(tally).toHaveAccessibleName(/Disagree: 50%, Unsure: 50%/);
    await unsure.click();
    await confirmMappingVote(page);
    await expect(tally).toHaveCount(0);
    expect(writes).toEqual(["agree"]);
  } finally {
    release.resolve(undefined);
  }
  await expect.poll(() => writes).toEqual(["agree", "cancel"]);
  await agree.last().click();
  await expect(agree.last()).toBeChecked();
  await expect(tally).toHaveCount(0);
});

test("older vote deliveries cannot roll back a selected statement's tally", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.allowSignedRead = true;
  await provisionSignedInDevice(page);
  const opinionSlugId = "trees";
  const item = mappingStatement({ opinionSlugId, text: "Plant more trees" });
  item.viewerVote = "agree";
  await page.route("**/opinion/fetch-page", (route) =>
    route.fulfill({ json: { items: [item], nextCursor: null } }),
  );
  await openInteractivePage({ page, path: "/activity/activity" });
  await expect(page.getByRole("img", { name: /Agree: 70%/ })).toBeVisible();
  const activityStreams = () =>
    [...projectApi.streams].filter(([, topics]) =>
      topics.includes("conversation:activity"),
    );
  await expect.poll(() => activityStreams().length).toBe(1);
  for (const [stream] of activityStreams()) {
    for (const delivery of [8, 6])
      stream.write(
        `id: delivery:${String(delivery)}\nevent: opinion_vote_counts_updated\ndata: ${JSON.stringify(
          {
            conversationSlugId: "activity",
            opinionVoteCounts: [
              {
                opinionSlugId,
                numParticipants: 10,
                numAgrees: delivery,
                numDisagrees: 10 - delivery,
                numPasses: 0,
              },
            ],
            timestamp: Date.now(),
          },
        )}\n\n`,
      );
  }
  await expect(page.getByRole("img", { name: /Agree: 80%/ })).toBeVisible();
  await expect(page.getByRole("radio", { checked: true })).toHaveAccessibleName(
    en.authoring_agree,
  );
});

test("a burst of new statements waits for the reader and an account removal leaves a stable slot", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  const trees = mappingStatement({
    opinionSlugId: "trees",
    text: "Plant more trees",
  });
  const buses = mappingStatement({
    opinionSlugId: "buses",
    text: "Run more buses",
  });
  const paths = mappingStatement({
    opinionSlugId: "paths",
    text: "Add walking paths",
  });
  let items = [trees, buses];
  let reads = 0;
  await page.route("**/opinion/fetch-page", (route) => {
    reads++;
    if (reads === 2 || reads === 3)
      return route.fulfill({ status: 503, json: {} });
    return route.fulfill({ json: { items, nextCursor: null } });
  });
  await openInteractivePage({ page, path: "/activity/activity" });
  const second = page.getByText(buses.opinion, { exact: true });
  await expect(second).toBeVisible();
  await expect.poll(() => projectApi.streams.size).toBe(1);
  const before = await second.boundingBox();
  items = [paths, buses];
  for (const stream of projectApi.streams.keys()) {
    stream.write(
      `event: opinion_redacted\ndata: ${JSON.stringify({
        conversationSlugId: "activity",
        opinions: [{ opinionSlugId: "trees", action: "hide_account" }],
        timestamp: Date.now(),
      })}\n\n`,
    );
    for (let index = 0; index < 8; index++)
      stream.write(
        `event: new_opinion\ndata: ${JSON.stringify({
          conversationSlugId: "activity",
          opinionSlugId: `new${String(index)}`,
          timestamp: Date.now(),
        })}\n\n`,
      );
  }
  await expect(
    page.getByText(en.statement_deleted_account, { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(en.statement_deleted, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(trees.opinion)).toHaveCount(0);
  await expect(page.getByRole("radio", { disabled: true })).toHaveCount(3);
  const show = page.getByRole("button", { name: en.polis_new_opinions });
  await expect(show).toBeVisible();
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(show).toBeVisible();
  expect((await second.boundingBox())?.y).toBe(before?.y);
  expect(reads).toBe(1);
  await show.press("Enter");
  await expect(
    page
      .getByRole("main")
      .getByText(en.participant_mapping_opinions_load_error),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: en.project_workspace_notifications })
      .getByText(en.participant_mapping_opinions_load_error),
  ).toBeVisible();
  await expect(second).toBeVisible();
  await expect(page.getByText(trees.opinion)).toHaveCount(0);
  await expect(show).toBeEnabled();
  await show.press("Enter");
  await expect(page.getByText(paths.opinion)).toBeInViewport();
  await expect(show).toHaveCount(0);
  await expect(
    page.getByText(en.statement_deleted, { exact: true }),
  ).toHaveCount(0);
  expect(reads).toBe(4);
});

test.describe("touch refresh", () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 740 } });
  test("only a completed downward pull at the top refreshes Statements", async ({
    page,
    projectApi,
  }) => {
    projectApi.conversationType = "polis";
    let reads = 0;
    const reply = Promise.withResolvers<undefined>();
    const items = Array.from({ length: 10 }, (_, i) =>
      mappingStatement({
        opinionSlugId: `item${String(i)}`,
        text: `Statement ${String(i)}`,
      }),
    );
    await page.route("**/opinion/fetch-page", async (route) => {
      reads++;
      if (reads === 2) await reply.promise;
      return route.fulfill({ json: { items, nextCursor: null } });
    });
    await openInteractivePage({ page, path: "/activity/activity" });
    await expect(page.getByText("Statement 0", { exact: true })).toBeVisible();
    const refresh = page.getByRole("button", { name: en.refresh, exact: true });
    await expect(refresh).not.toBeInViewport();
    const spinner = page.getByRole("progressbar", { name: en.refresh });
    const main = page.locator("main");
    const cdp = await page.context().newCDPSession(page);
    async function pull(distance: number) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: 150, y: 240 }],
      });
      for (const offset of [25, distance])
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: 150, y: 240 + offset }],
        });
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    }
    const fullPull = 200;
    await main.evaluate((node) => (node.scrollTop = 350));
    await pull(fullPull);
    await main.evaluate((node) => (node.scrollTop = 0));
    await pull(130);
    await expect.poll(() => projectApi.streams.size).toBe(1);
    for (const stream of projectApi.streams.keys())
      stream.write(
        `event: new_opinion\ndata: ${JSON.stringify({ conversationSlugId: "activity", opinionSlugId: "extra", timestamp: Date.now() })}\n\n`,
      );
    const updates = page.getByRole("button", { name: en.polis_new_opinions });
    await expect(updates).toBeInViewport();
    await main.evaluate((node) => (node.scrollTop = 650));
    await expect(updates).toBeInViewport();
    await main.evaluate((node) => (node.scrollTop = 0));
    expect(reads).toBe(1);
    await pull(fullPull);
    try {
      await expect.poll(() => reads).toBe(2);
      await expect(spinner).toBeInViewport({ ratio: 1 });
      await pull(fullPull);
      await expect(spinner).toBeInViewport({ ratio: 1 });
      const landscape = { width: 740, height: 375 };
      await page.setViewportSize(landscape);
      await expect
        .poll(() =>
          spinner.evaluate((node) => {
            const bounds = node.getBoundingClientRect();
            return bounds.x + bounds.width / 2;
          }),
        )
        .toBeCloseTo(landscape.width / 2, 0);
    } finally {
      reply.resolve(undefined);
    }
    await expect(spinner).toBeHidden();
    await expect(updates).toHaveCount(0);
    expect(reads).toBe(2);
    await refresh.focus();
    await expect(refresh).toBeInViewport();
    await refresh.press("Enter");
    await expect.poll(() => reads).toBe(3);
    await expect(refresh).toBeFocused();
  });
});

test("a one-at-a-time Mapping link leads the queue once and supports Previous", async ({
  page,
  projectApi,
}) => {
  await prepareMappingCards({ page, projectApi });
  projectApi.mappingReportParticipants = 2;
  const opinion = mappingStatement({
    opinionSlugId: "buses",
    text: "Run more buses",
  });
  await mockOpinionTarget({ page, opinion });
  await openInteractivePage({
    page,
    path: "/activity/activity?opinion=buses",
  });
  const target = page.locator("[data-linked-opinion]");
  await expect(target).toContainText(opinion.opinion);
  await expect(target.getByRole("radio")).toHaveCount(3);
  await expect(page.getByRole("progressbar")).toHaveAttribute("value", "0");
  await page
    .getByRole("button", { name: en.authoring_next, exact: true })
    .click();
  await expect(page.getByText("Plant more trees")).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveAttribute("value", "0");
  await page
    .getByRole("link", { name: en.draft_preview_analysis, exact: true })
    .click();
  await expect(page).toHaveURL(/tab=analysis/);
  await page.goBack();
  await expect(page.getByText("Plant more trees")).toBeVisible();
  await page
    .getByRole("button", { name: en.authoring_previous, exact: true })
    .click();
  await expect(target).toContainText(opinion.opinion);
});

test("Mapping progress changes only when a withdrawal is confirmed", async ({
  page,
  projectApi,
}) => {
  await prepareMappingCards({ page, projectApi });
  await provisionSignedInDevice(page);
  const opinion = mappingStatement({
    opinionSlugId: "trees",
    text: "Plant more trees",
  });
  await mockOpinionTarget({ page, opinion });
  let writes = 0;
  const votes = () =>
    writes
      ? []
      : [
          {
            opinionSlugId: opinion.opinionSlugId,
            sourceVersion: opinion.displayContent.sourceVersion,
            votingAction: "agree",
          },
        ];
  await page.route("**/participant/mapping/ballot", (route) =>
    route.fulfill({
      json: { totalCount: 2, votedCount: votes().length, votes: votes() },
    }),
  );
  await page.route("**/participant/mapping/votes", (route) =>
    route.fulfill({ json: votes() }),
  );
  await page.route("**/vote/cast", (route) => {
    expect(route.request().postDataJSON()).toMatchObject({
      chosenOption: "cancel",
    });
    writes++;
    return route.fulfill({ json: { success: true } });
  });
  await openInteractivePage({ page, path: "/activity/activity?opinion=trees" });
  const progress = page.getByRole("progressbar");
  const agree = page.getByRole("radio", {
    name: en.authoring_agree,
    exact: true,
  });
  await expect(agree).toBeChecked();
  await agree.click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: en.project_create_cancel })
    .click();
  await expect(progress).toHaveAttribute("aria-valuetext", "1 of 2");
  expect(writes).toBe(0);
  await agree.click();
  await confirmMappingVote(page);
  await expect(progress).toHaveAttribute("aria-valuetext", "0 of 2");
  await expect.poll(() => writes).toBe(1);
});

test("removing a linked statement announces it and keeps the current turn", async ({
  page,
  projectApi,
}) => {
  await prepareMappingCards({ page, projectApi });
  await mockOpinionTarget({
    page,
    opinion: mappingStatement({
      opinionSlugId: "trees",
      text: "Plant more trees",
    }),
  });
  await openInteractivePage({ page, path: `${brandedActivity}?opinion=trees` });
  await expect(page.locator("[data-linked-opinion]")).toBeInViewport();
  await page
    .getByRole("button", { name: en.authoring_next, exact: true })
    .click();
  await expect(page.getByText("Run more buses")).toBeVisible();
  await page.route("**/opinion/fetch-by-slug-id-list", (route) =>
    route.fulfill({ json: [] }),
  );
  await expect.poll(() => projectApi.streams.size).toBe(1);
  for (const stream of projectApi.streams.keys())
    stream.write(
      `event: opinion_redacted\ndata: ${JSON.stringify({
        conversationSlugId: "activity",
        opinions: [{ opinionSlugId: "trees", action: "redact" }],
        timestamp: Date.now(),
      })}\n\n`,
    );
  await expect(
    page
      .getByRole("region", { name: en.project_workspace_notifications })
      .getByText(en.participant_statement_unavailable),
  ).toBeVisible();
  await expect(page.getByText("Run more buses")).toBeVisible();
  await page
    .getByRole("button", { name: en.authoring_next, exact: true })
    .click();
  await expect(page.getByText(en.mapping_preview_complete)).toBeVisible();
});

test("Mapping allows quick corrections after a slow guest handoff and confirms on review", async ({
  page,
  projectApi,
}) => {
  await prepareMappingCards({ page, projectApi });
  const choices: string[] = [];
  const history = Promise.withResolvers<undefined>();
  const savedVotes = () => [
    {
      opinionSlugId: "trees",
      sourceVersion: firstVersion,
      votingAction: choices.at(-1),
    },
  ];
  await page.route("**/participant/mapping/votes", (route) =>
    route.fulfill({ json: savedVotes() }),
  );
  await page.route("**/auth/session", (route) =>
    route.fulfill({
      json: choices.length
        ? { kind: "guest", userId: "09c2a7e3-aa70-49fd-bec1-74ab970850b9" }
        : { kind: "visitor" },
    }),
  );
  await page.route("**/participant/mapping/ballot", async (route) => {
    if (
      !z
        .object({ includeVotes: z.boolean() })
        .parse(route.request().postDataJSON()).includeVotes
    )
      return route.fallback();
    await history.promise;
    await route.fulfill({
      json: {
        totalCount: 2,
        votedCount: savedVotes().length,
        votes: savedVotes(),
      },
    });
  });
  await page.route("**/vote/cast", (route) => {
    choices.push(
      z
        .object({ chosenOption: z.string() })
        .parse(route.request().postDataJSON()).chosenOption,
    );
    return route.fulfill({ json: { success: true } });
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  await openInteractivePage({ page, path: "/activity/activity" });
  const agree = page.getByRole("radio", {
    name: en.authoring_agree,
    exact: true,
  });
  const disagree = page.getByRole("radio", {
    name: en.authoring_disagree,
    exact: true,
  });
  await expect(agree).toBeEnabled();
  await page.clock.pauseAt(
    new Date(await page.evaluate(() => Date.now() + 1000)),
  );
  try {
    const reading = page.waitForRequest("**/participant/mapping/ballot");
    await agree.click();
    await reading;
    // A slow first history read must not consume the correction window.
    await page.clock.runFor(1500);
    await expect(page.getByText("Plant more trees")).toBeVisible();
    await expect(agree).toBeChecked();
  } finally {
    history.resolve(undefined);
  }
  await expect(page.getByRole("radiogroup")).not.toHaveAttribute(
    "aria-readonly",
    "true",
  );
  await page.clock.runFor(600);
  await disagree.click();
  await expect.poll(() => choices).toEqual(["agree", "disagree"]);
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuetext",
    "1 of 2",
  );
  await page.clock.runFor(500);
  await expect(disagree).toBeChecked();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.clock.resume();
  await expect(page.getByText("Run more buses")).toBeVisible();
  await page
    .getByRole("button", { name: en.authoring_previous, exact: true })
    .click();
  await expect(disagree).toBeChecked();
  await agree.click();
  await confirmMappingVote(page, en.authoring_agree);
  await expect(agree).toBeChecked();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(() => choices).toEqual(["agree", "disagree", "agree"]);
});

test("a lost vote reply can be checked after auto-advance without voting twice", async ({
  page,
  projectApi,
}) => {
  await prepareMappingCards({ page, projectApi });
  await provisionSignedInDevice(page);
  let writes = 0;
  let restored = false;
  await page.route("**/participant/mapping/votes", (route) => {
    if (!writes) return route.fulfill({ json: [] });
    if (!restored)
      return route.fulfill({ status: 503, headers: { "Retry-After": "90" } });
    return route.fulfill({
      json: [
        {
          opinionSlugId: "trees",
          sourceVersion: firstVersion,
          votingAction: "agree",
        },
      ],
    });
  });
  const reply = Promise.withResolvers<undefined>();
  await page.route("**/vote/cast", async (route) => {
    writes++;
    await reply.promise;
    await route.abort("connectionreset");
  });
  await openInteractivePage({ page, path: "/activity/activity" });
  const review = page.getByRole("button", { name: en.mapping_review_vote });
  const agree = page.getByRole("radio", {
    name: en.authoring_agree,
    exact: true,
  });
  try {
    await agree.click();
    await expect(page.getByText("Run more buses")).toBeVisible();
    await expect(review).toBeHidden();
  } finally {
    reply.resolve(undefined);
  }
  await review.click();
  await expect(page.getByText("Plant more trees")).toBeVisible();
  await expect(review).toBeHidden();
  const unconfirmed = page.getByText(en.settings_change_unconfirmed);
  await expect(unconfirmed).toBeVisible();
  restored = true;
  await page
    .getByRole("button", { name: en.project_create_check_again })
    .click();
  await expect(unconfirmed).toBeHidden();
  await expect(agree).toBeChecked();
  expect(writes).toBe(1);
});

async function openFirstVote({
  page,
  projectApi,
  afterCast,
  signedPage,
}: {
  page: Page;
  projectApi: ProjectApi;
  afterCast: "guest" | "signed-in";
  signedPage?: Promise<undefined>;
}) {
  projectApi.conversationType = "polis";
  projectApi.allowSignedRead = true;
  const admission = Promise.withResolvers<undefined>();
  const checking = page.waitForRequest("**/participant/onboarding/status");
  const cast = Promise.withResolvers<undefined>();
  let accepted = false;
  await page.route("**/auth/session", (route) =>
    route.fulfill({
      json: accepted
        ? { kind: afterCast, userId: "09c2a7e3-aa70-49fd-bec1-74ab970850b9" }
        : { kind: "visitor" },
    }),
  );
  await page.route("**/opinion/fetch-page", async (route) => {
    const text = accepted ? "More trees" : "More trees (original)";
    if (accepted) await signedPage;
    const item = mappingStatement({ opinionSlugId: "trees", text });
    if (accepted && afterCast === "guest") item.viewerVote = "agree";
    return route.fulfill({
      json: {
        items: [item],
        nextCursor: null,
      } satisfies PostApiV1OpinionFetchPageResponse,
    });
  });
  await page.route("**/participant/onboarding/status", async (route) => {
    await admission.promise;
    await route.fulfill({ json: { status: "ready" } });
  });
  await page.route("**/vote/cast", async (route) => {
    if (accepted) return route.fulfill({ status: 403, json: {} });
    await cast.promise;
    accepted = true;
    await route.fulfill({ json: { success: true } });
  });
  await openInteractivePage({ page, path: "/activity/activity" });
  const agree = page.getByRole("radio", {
    name: en.authoring_agree,
    exact: true,
  });
  const tally = page.getByRole("img", { name: /Agree: 73%/ });
  try {
    await checking;
    await agree.click();
    await expect(
      page.getByText(en.participant_mapping_votes_checking),
    ).toBeVisible();
    await expect(agree).not.toBeChecked();
    await expect(tally).toBeHidden();
    const casting = page.waitForRequest("**/vote/cast");
    admission.resolve(undefined);
    await casting;
    await expect(agree).toBeChecked();
    await expect(agree).not.toHaveAttribute("aria-busy", "true");
    await expect(tally).toBeVisible();
  } finally {
    admission.resolve(undefined);
    cast.resolve(undefined);
  }
  if (!signedPage)
    await expect(page.getByText("More trees", { exact: true })).toBeVisible();
  return { agree, tally };
}

test("a concurrent sign-in does not inherit a visitor's pending vote", async ({
  page,
  projectApi,
}) => {
  await page.route("**/participant/mapping/votes", (route) =>
    route.fulfill({ json: [] }),
  );
  const { agree, tally } = await openFirstVote({
    page,
    projectApi,
    afterCast: "signed-in",
  });
  await expect(agree).toBeEnabled();
  await expect(agree).not.toBeChecked();
  await expect(tally).not.toBeVisible();
  await expect(page.getByText(en.settings_change_unconfirmed)).toHaveCount(0);
});

test("the first guest vote keeps its breakdown through a slow signed page and rolls back a rejected change", async ({
  page,
  projectApi,
}) => {
  const signedPage = Promise.withResolvers<undefined>();
  const signedRead = page.waitForRequest(
    (request) =>
      request.url().endsWith("/opinion/fetch-page") &&
      !!request.headers().authorization,
  );
  const { agree, tally } = await openFirstVote({
    page,
    projectApi,
    afterCast: "guest",
    signedPage: signedPage.promise,
  });
  try {
    await signedRead;
    await expect(agree).toBeChecked();
    await expect(tally).toBeVisible();
  } finally {
    signedPage.resolve(undefined);
  }
  await expect(page.getByText("More trees", { exact: true })).toBeVisible();
  await expect(page.getByRole("radiogroup")).not.toHaveAttribute(
    "aria-readonly",
    "true",
  );
  const disagree = page.getByRole("radio", {
    name: en.authoring_disagree,
    exact: true,
  });
  await disagree.click();
  await confirmMappingVote(page, en.authoring_disagree);
  await expect(
    page.getByText(en.participant_mapping_vote_failed),
  ).toBeVisible();
  await expect(agree).toBeChecked();
  await expect(tally).toBeVisible();
});

async function openMappingOnboarding({
  page,
  projectApi,
  embedded = false,
}: {
  page: Page;
  projectApi: ProjectApi;
  embedded?: boolean;
}) {
  projectApi.conversationType = "polis";
  projectApi.allowSignedRead = true;
  await page.route("**/opinion/fetch-page", (route) =>
    route.fulfill({ json: { items: [], nextCursor: null } }),
  );
  await page.route("**/participant/mapping/votes", (route) =>
    route.fulfill({ json: [] }),
  );
  if (embedded) {
    await openInteractivePage({ page, path: "/activity/activity/embed" });
  } else {
    await openInteractivePage({ page, path: `/project/${listedAddress}` });
    await openLink({ page, href: brandedActivity });
  }
  const add = page.getByRole("button", {
    name: en.participant_statement_add,
    exact: true,
  });
  const historyLength = await page.evaluate(() => history.length);
  await add.click();
  return { add, historyLength };
}

test("embedded onboarding leaves the host's history untouched", async ({
  page,
  projectApi,
}) => {
  await page.route("**/participant/onboarding/status", (route) =>
    route.fulfill({
      json: {
        status: "onboarding_required",
        nextStep: { kind: "account", purpose: "login" },
      } satisfies PostApiV1ConversationParticipantOnboardingStatusResponse,
    }),
  );
  const { add, historyLength } = await openMappingOnboarding({
    page,
    projectApi,
    embedded: true,
  });
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("link")).toHaveAttribute(
    "href",
    "/activity/activity?login=1",
  );
  expect(await page.evaluate(() => history.length)).toBe(historyLength);
  await page.keyboard.press("Escape");
  await expect(add).toBeFocused();
  await expect(page).toHaveURL("/activity/activity/embed");
});

test("participant onboarding Back edits the recipient, then returns to the activity", async ({
  page,
  projectApi,
}) => {
  await mockReturningLogin(page);
  await page.route("**/participant/onboarding/status", (route) =>
    route.fulfill({
      json: {
        status: "onboarding_required",
        nextStep: { kind: "account", purpose: "login" },
      } satisfies PostApiV1ConversationParticipantOnboardingStatusResponse,
    }),
  );
  let sends = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/auth/email/authenticate")) sends++;
  });
  const { add } = await openMappingOnboarding({ page, projectApi });
  const dialog = page.getByRole("dialog");
  const email = dialog.getByRole("textbox", { name: en.auth_email });
  const code = dialog.getByRole("textbox", { name: en.auth_code_label });
  await email.fill("member@example.org");
  await dialog.getByRole("button", { name: en.auth_continue }).click();
  await code.fill("123");
  await page.goBack();
  await expect(email).toHaveValue("member@example.org");
  await page.goForward();
  await expect(code).toHaveValue("");
  await dialog.getByRole("button", { name: en.auth_change_email }).click();
  await expect(email).toBeFocused();
  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(add).toBeFocused();
  await expect(page).toHaveURL(brandedActivity);
  expect(sends).toBe(1);
  await page
    .getByRole("banner")
    .getByRole("link", { name: "The neighbourhood", exact: true })
    .click();
  await expect(page).toHaveURL(`/project/${listedAddress}`);
  await page.goForward();
  await expect(page).toHaveURL(brandedActivity);
});

async function requireParticipantLogin(page: Page) {
  await mockReturningLogin(page);
  let checks = 0;
  await page.route("**/participant/onboarding/status", (route) =>
    route.fulfill({
      json:
        ++checks === 1
          ? {
              status: "onboarding_required",
              nextStep: { kind: "account", purpose: "login" },
            }
          : { status: "ready" },
    }),
  );
  return () => checks;
}

test("completed participant onboarding resumes the editor without leaving login in Back history", async ({
  page,
  projectApi,
}) => {
  const checks = await requireParticipantLogin(page);
  await openMappingOnboarding({ page, projectApi });
  await completeEmailLogin({ page, labels: en });
  await expect(
    page
      .getByRole("dialog", { name: en.participant_statement_add })
      .getByRole("textbox"),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL(`/project/${listedAddress}`);
  expect(checks()).toBe(2);
});

test("Mapping onboarding casts the original vote once after login and a slow history read", async ({
  page,
  projectApi,
}) => {
  await prepareMappingCards({ page, projectApi });
  await requireParticipantLogin(page);
  const history = Promise.withResolvers<undefined>();
  const writes: unknown[] = [];
  const vote = { opinionSlugId: "trees", sourceVersion: firstVersion };
  await page.setViewportSize({ width: 360, height: 740 });
  const savedVotes = () =>
    writes.length ? [{ ...vote, votingAction: "agree" }] : [];
  await page.route("**/participant/mapping/votes", (route) =>
    route.fulfill({ json: savedVotes() }),
  );
  await page.route("**/participant/mapping/ballot", async (route) => {
    if (
      !z
        .object({ includeVotes: z.boolean() })
        .parse(route.request().postDataJSON()).includeVotes
    )
      return route.fallback();
    await history.promise;
    await route.fulfill({
      json: {
        totalCount: 2,
        votedCount: savedVotes().length,
        votes: savedVotes(),
      },
    });
  });
  await page.route("**/vote/cast", (route) => {
    writes.push(route.request().postDataJSON());
    return route.fulfill({ json: { success: true } });
  });
  await openInteractivePage({ page, path: `/ar${brandedActivity}` });
  const agree = page.getByRole("radio", {
    name: ar.authoring_agree,
    exact: true,
  });
  try {
    await agree.click();
    const reading = page.waitForRequest("**/participant/mapping/ballot");
    await completeEmailLogin({ page, labels: ar });
    await reading;
    await expect(
      page.getByText(ar.participant_mapping_votes_checking),
    ).toBeInViewport();
    await expect(
      page.getByText(ar.participant_onboarding_ready_notice),
    ).toHaveCount(0);
    expect(writes).toEqual([]);
  } finally {
    history.resolve(undefined);
  }
  await expect
    .poll(() => writes)
    .toMatchObject([{ ...vote, chosenOption: "agree" }]);
  await expect(agree).toBeChecked();
  await expect(
    page.getByText(ar.participant_mapping_votes_checking),
  ).toBeHidden();
  await expect(page.getByText("Run more buses", { exact: true })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.reload();
  await expect(agree).toBeChecked();
  expect(writes).toHaveLength(1);
});

test("Mapping explains when a statement disappears during onboarding", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.allowSignedRead = true;
  await requireParticipantLogin(page);
  const opinion = mappingStatement({
    opinionSlugId: "trees",
    text: "Plant more trees",
  });
  const other = mappingStatement({
    opinionSlugId: "buses",
    text: "Run more buses",
  });
  await page.route("**/opinion/fetch-page", (route) =>
    route.fulfill({
      json: {
        items: [route.request().headers().authorization ? other : opinion],
        nextCursor: null,
      },
    }),
  );
  await page.route("**/participant/mapping/votes", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/opinion/fetch-by-slug-id-list", (route) =>
    route.fulfill({ json: [] }),
  );
  let casts = 0;
  await page.route("**/vote/cast", (route) => {
    casts++;
    return route.fulfill({ json: { success: true } });
  });
  await openInteractivePage({ page, path: brandedActivity });
  await page
    .getByRole("radio", { name: en.authoring_agree, exact: true })
    .click();
  await completeEmailLogin({ page, labels: en });
  await expect(
    page.getByText(en.participant_statement_unavailable),
  ).toBeVisible();
  await expect(page.getByText("Run more buses", { exact: true })).toBeVisible();
  expect(casts).toBe(0);
});

test("onboarding preserves an account's existing vote until the participant chooses again", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.allowSignedRead = true;
  await requireParticipantLogin(page);
  const opinion = mappingStatement({
    opinionSlugId: "trees",
    text: "Plant more trees",
  });
  await mockOpinionTarget({
    page,
    opinion: { ...opinion, viewerVote: "disagree" },
  });
  await page.route("**/opinion/fetch-page", (route) =>
    route.fulfill({
      json: {
        items: route.request().headers().authorization ? [] : [opinion],
        nextCursor: null,
      },
    }),
  );
  let casts = 0;
  await page.route("**/vote/cast", (route) => {
    casts++;
    return route.fulfill({ json: { success: true } });
  });
  await openInteractivePage({ page, path: brandedActivity });
  const agree = page.getByRole("radio", {
    name: en.authoring_agree,
    exact: true,
  });
  await agree.click();
  await completeEmailLogin({ page, labels: en });
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("radio", { checked: true })).toHaveAccessibleName(
    en.authoring_disagree,
  );
  expect(casts).toBe(0);
  await agree.click();
  await confirmMappingVote(page, en.authoring_agree);
  await expect(agree).toBeChecked();
  await expect.poll(() => casts).toBe(1);
});

test("a first guest survey answer resumes the vote even if Discover reorders the list", async ({
  page,
  projectApi,
}) => {
  await voteAfterGuestSurvey({ page, projectApi, interruptSession: false });
});

test("retrying guest identification resumes the vote without replaying the survey answer", async ({
  page,
  projectApi,
}) => {
  await voteAfterGuestSurvey({ page, projectApi, interruptSession: true });
});

async function voteAfterGuestSurvey({
  page,
  projectApi,
  interruptSession,
}: {
  page: Page;
  projectApi: ProjectApi;
  interruptSession: boolean;
}) {
  projectApi.conversationType = "polis";
  projectApi.allowSignedRead = true;
  const opinion = mappingStatement({
    opinionSlugId: "trees",
    text: "Plant more trees",
  });
  const other = mappingStatement({
    opinionSlugId: "buses",
    text: "Run more buses",
  });
  const writes: unknown[] = [];
  let sessionUnavailable = interruptSession;
  let answerWrites = 0;
  await page.route("**/auth/session", (route) => {
    if (answerWrites && sessionUnavailable)
      return route.fulfill({ status: 503 });
    return route.fulfill({
      json: answerWrites
        ? { kind: "guest", userId: signedInSession.userId }
        : { kind: "visitor" },
    });
  });
  await mockOpinionTarget({ page, opinion });
  await page.route("**/opinion/fetch-page", (route) =>
    route.fulfill({
      json: { items: answerWrites ? [other] : [opinion], nextCursor: null },
    }),
  );
  await page.route("**/participant/mapping/votes", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/participant/onboarding/status", (route) => {
    if (answerWrites) return route.fulfill({ json: { status: "ready" } });
    return route.fulfill({
      json: {
        status: "onboarding_required",
        nextStep: {
          kind: "survey",
          routeResolution: { kind: "question", questionSlugId: "travel" },
        },
      },
    });
  });
  await page.route("**/participant/onboarding/survey/read", (route) =>
    route.fulfill({
      json: {
        success: true,
        canEdit: true,
        isClosed: false,
        currentRevision: 1,
        reviewToken: "a".repeat(64),
        surveyGate: {
          hasSurvey: true,
          canParticipate: false,
          status: "in_progress",
        },
        questions: [
          {
            questionSlugId: "travel",
            displayOrder: 0,
            questionText: "Travel?",
            questionType: "choice",
            choiceDisplay: "list",
            constraints: { type: "choice", minSelections: 1, maxSelections: 1 },
            isRequired: true,
            isPublicAggregateSuppressionEnabled: false,
            isPassed: false,
            isMissingRequired: true,
            isStale: false,
            currentSemanticVersion: 1,
            isCurrentAnswerValid: false,
            options: ["rail", "road"].map((optionText, displayOrder) => ({
              optionSlugId: optionText,
              optionText,
              allowsText: false,
              displayOrder,
            })),
            displayContent: {
              sourceVersion: firstVersion,
              status: "not_requested",
              translationControl: null,
            },
          },
        ],
      } satisfies PostApiV1ConversationParticipantOnboardingSurveyReadResponse,
    }),
  );
  await page.route("**/participant/onboarding/survey/save", (route) => {
    answerWrites++;
    return route.fulfill({
      json: { saved: true, participationStatus: { status: "ready" } },
    });
  });
  await page.route("**/vote/cast", (route) => {
    writes.push(route.request().postDataJSON());
    return route.fulfill({ json: { success: true } });
  });
  await openInteractivePage({ page, path: brandedActivity });
  await page
    .getByRole("radio", { name: en.authoring_disagree, exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "rail" }).check();
  expect(writes).toEqual([]);
  await dialog
    .getByRole("button", { name: en.authoring_next, exact: true })
    .click();
  if (interruptSession) {
    const retry = dialog.getByRole("button", { name: en.auth_retry });
    await expect(retry).toBeFocused();
    expect(writes).toHaveLength(0);
    sessionUnavailable = false;
    await retry.press("Enter");
  }
  await expect(page.getByRole("radio", { checked: true })).toHaveAccessibleName(
    en.authoring_disagree,
  );
  expect(answerWrites).toBe(1);
  await expect
    .poll(() => writes)
    .toMatchObject([
      {
        opinionSlugId: "trees",
        sourceVersion: firstVersion,
        chosenOption: "disagree",
      },
    ]);
}

test("participant onboarding keeps survey history through a lost save reply and a failed status check", async ({
  page,
  projectApi,
}) => {
  await provisionSignedInDevice(page);
  const question = (questionSlugId: string) =>
    ({
      status: "onboarding_required",
      nextStep: {
        kind: "survey",
        routeResolution: { kind: "question", questionSlugId },
      },
    }) satisfies PostApiV1ConversationParticipantOnboardingStatusResponse;
  let saves = 0;
  let statusUnavailable = false;
  await page.route("**/participant/onboarding/status", (route) =>
    statusUnavailable
      ? route.fulfill({ status: 503 })
      : route.fulfill({ json: question(saves ? "last" : "first") }),
  );
  const original = {
    questionText: "Continuer ?",
    options: [
      { optionSlugId: "yes", optionText: "Oui" },
      { optionSlugId: "no", optionText: "Non" },
    ],
  };
  const translated = {
    questionText: "Continue?",
    options: [
      { optionSlugId: "yes", optionText: "yes" },
      { optionSlugId: "no", optionText: "no" },
    ],
  };
  let reads = 0;
  await page.route("**/content-translation/request", (route) => {
    const subject = {
      kind: "survey_question",
      conversationSlugId: "activity",
      questionSlugId: "first",
    } as const;
    expect(route.request().postDataJSON()).toEqual({
      subject: { ...subject, sourceVersion: firstVersion },
      targetLanguageCode: "en",
      requestMode: "read_existing",
    });
    // An option-only edit can race the read without changing sourceVersion.
    reads++;
    return route.fulfill({
      json: {
        success: true,
        subject,
        content: {
          kind: "translatable",
          sourceVersion: firstVersion,
          initialMode: "original",
          translation: {
            status: "completed",
            sourceLanguage: {
              kind: "recognized",
              languageCode: "fr",
              label: "French",
            },
            targetLanguageCode: "en",
          },
          variants: {
            original:
              reads === 1
                ? {
                    ...original,
                    options: original.options.map((o) => ({
                      ...o,
                      optionText: "Autre",
                    })),
                  }
                : original,
            translated,
          },
        },
      } satisfies PostApiV1ContentTranslationRequestResponse,
    });
  });
  await page.route("**/participant/onboarding/survey/read", (route) =>
    route.fulfill({
      json: {
        success: true,
        canEdit: true,
        isClosed: false,
        currentRevision: 1,
        reviewToken: "a".repeat(64),
        surveyGate: {
          hasSurvey: true,
          canParticipate: false,
          status: "in_progress",
        },
        // The participant already answered the middle question on a prior visit.
        questions: ["first", "answered", "last"].map(
          (questionSlugId, displayOrder) => {
            const saved =
              questionSlugId === "answered" ||
              (questionSlugId === "first" && saves > 0);
            return {
              questionSlugId,
              displayOrder,
              questionText:
                questionSlugId === "first"
                  ? original.questionText
                  : `Question ${questionSlugId}`,
              questionType: "choice",
              choiceDisplay: "list",
              constraints: {
                type: "choice",
                minSelections: 1,
                maxSelections: 1,
              },
              isRequired: questionSlugId !== "last",
              isPublicAggregateSuppressionEnabled: false,
              isPassed: false,
              isMissingRequired: !saved && questionSlugId !== "last",
              answeredQuestionSemanticVersion: saved ? 1 : undefined,
              isStale: false,
              currentSemanticVersion: 1,
              isCurrentAnswerValid: saved,
              currentAnswer: saved
                ? {
                    questionType: "choice",
                    optionSlugIds: ["yes"],
                    optionTextValues:
                      questionSlugId === "first"
                        ? { yes: "By train" }
                        : undefined,
                  }
                : undefined,
              options: (questionSlugId === "first"
                ? original
                : translated
              ).options.map((option, index) => ({
                ...option,
                allowsText:
                  questionSlugId === "first" && option.optionSlugId === "yes",
                displayOrder: index,
              })),
              displayContent:
                questionSlugId === "first"
                  ? {
                      sourceVersion: firstVersion,
                      status: "available",
                      mode: "original",
                      content: original,
                      translationControl: {
                        status: "completed",
                        alternateMode: "translated",
                        canRequestAlternate: true,
                      },
                    }
                  : {
                      sourceVersion: firstVersion,
                      status: "not_requested",
                      translationControl: null,
                    },
            };
          },
        ),
      } satisfies PostApiV1ConversationParticipantOnboardingSurveyReadResponse,
    }),
  );
  await page.route("**/participant/onboarding/survey/save", (route) => {
    saves++;
    if (saves === 2) {
      expect(route.request().postDataJSON()).toMatchObject({
        questionSlugId: "last",
        answer: null,
      });
      return route.fulfill({ status: 429 });
    }
    expect(route.request().postDataJSON()).toMatchObject({
      answer: { optionSlugIds: ["yes"], optionTextValues: { yes: "By train" } },
    });
    // The read confirms the saved answer, but the next step is unavailable.
    statusUnavailable = true;
    return route.abort();
  });
  const { add } = await openMappingOnboarding({ page, projectApi });
  const dialog = page.getByRole("dialog");
  const yes = dialog.getByRole("radio", { name: "yes" });
  const firstPosition = dialog.getByText("1 of 3", { exact: true });
  const lastPosition = dialog.getByText("3 of 3", { exact: true });
  const next = dialog.getByRole("button", {
    name: en.authoring_next,
    exact: true,
  });
  const back = dialog.getByRole("button", {
    name: en.participant_activity_back,
  });
  await expect(firstPosition).toBeVisible();
  await expect(next).toBeDisabled();
  await expect(back).toBeEnabled();
  await expect(dialog).toHaveAccessibleName(/^Continuer \?/);
  await expect(dialog.getByRole("progressbar")).toHaveCount(0);
  const oui = dialog.getByRole("radio", { name: "Oui" });
  await oui.check();
  const detail = dialog.getByRole("textbox");
  await detail.fill("By train");
  const translate = dialog.getByRole("button", {
    name: en.participant_translation_show_translation,
  });
  await translate.click();
  await expect(dialog.getByText(en.authoring_action_failed)).toBeVisible();
  await expect(oui).toBeChecked();
  await translate.click();
  await expect(yes).toBeChecked();
  await expect(detail).toHaveValue("By train");
  await expect(dialog).toHaveAccessibleName(/^Continue\?/);
  await dialog
    .getByRole("button", { name: en.participant_translation_show_original })
    .click();
  await expect(oui).toBeChecked();
  expect(reads).toBe(2);
  await expect(dialog).toHaveAccessibleName(/^Continuer \?/);
  await page.setViewportSize({ width: 320, height: 480 });
  await next.click();
  const retry = dialog.getByRole("button", { name: en.auth_retry });
  await expect(retry).toBeInViewport({ ratio: 1 });
  await expect(retry).toBeFocused();
  statusUnavailable = false;
  await retry.press("Enter");
  await expect(dialog).toHaveAccessibleName("Question last");
  await expect(lastPosition).toBeInViewport({ ratio: 1 });
  await expect(
    dialog.getByText(en.participant_survey_activity_questions),
  ).toHaveCount(0);
  await expect(next).toBeEnabled();
  await expect(dialog.getByRole("button", { name: en.auth_skip })).toHaveCount(
    0,
  );
  await page.goBack();
  await expect(firstPosition).toBeVisible();
  await expect(oui).toBeChecked();
  await expect(detail).toHaveValue("By train");
  await page.goForward();
  await expect(lastPosition).toBeVisible();
  await back.click();
  await expect(oui).toBeChecked();
  await next.click();
  await expect(dialog.getByText("Question last")).toBeVisible();
  expect(saves).toBe(1);
  await next.click();
  await expect(
    dialog.getByText(en.participant_survey_save_error),
  ).toBeVisible();
  await dialog.getByRole("button", { name: en.workspace_dialog_close }).click();
  await expect(add).toBeFocused();
  await expect(page).toHaveURL(brandedActivity);
  expect(saves).toBe(2);
  await page.goBack();
  await expect(page).toHaveURL(`/project/${listedAddress}`);
});

test("a posting restriction disables submission before approval and leaves Mapping votes available", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.allowSignedRead = true;
  projectApi.participationRestriction = "contributions";
  await provisionSignedInDevice(page);
  await page.route("**/opinion/fetch-page", (route) =>
    route.fulfill({
      json: {
        items: [
          mappingStatement({
            opinionSlugId: "trees",
            text: "Plant more trees",
          }),
        ],
        nextCursor: null,
      },
    }),
  );
  await page.route("**/participant/mapping/votes", (route) =>
    route.fulfill({ json: [] }),
  );
  await openInteractivePage({ page, path: brandedActivity });
  await expect(
    page.getByText(en.participant_moderation_notice_posts),
  ).toBeVisible();
  const add = page.getByRole("button", {
    name: en.participant_statement_add,
    exact: true,
  });
  await expect(add).toBeDisabled();
  const agree = page.getByRole("radio", {
    name: en.authoring_agree,
    exact: true,
  });
  await expect(agree).toBeEnabled();
  await page.route("**/participant/onboarding/status", (route) =>
    route.fulfill({ json: { status: "ready" } }),
  );
  await page.route("**/vote/cast", (route) =>
    route.fulfill({
      status: 403,
      json: { code: "participant_restricted", restriction: "all" },
    }),
  );
  await agree.click();
  await expect(
    page.getByText(en.participant_moderation_notice_all),
  ).toBeVisible();
  await expect(agree).not.toBeChecked();
  await expect(agree).toBeDisabled();
  projectApi.participationRestriction = "all";
  await page.reload();
  await expect(
    page.getByText(en.participant_moderation_notice_all),
  ).toBeVisible();
  await expect(add).toBeDisabled();
  await expect(agree).toBeDisabled();
});

test("a queued vote correction rechecks participation after the first vote is rejected", async ({
  page,
  projectApi,
}) => {
  await prepareMappingCards({ page, projectApi });
  await provisionSignedInDevice(page);
  await mockParticipantWorkspace(page);
  await page.route("**/participant/mapping/votes", (route) =>
    route.fulfill({ json: [] }),
  );
  const pending = Promise.withResolvers<undefined>();
  let casts = 0;
  await page.route("**/vote/cast", async (route) => {
    casts++;
    await pending.promise;
    await route.fulfill({ status: 403 });
  });
  await openInteractivePage({ page, path: "/activity/activity" });
  try {
    const cast = page.waitForRequest("**/vote/cast");
    await page
      .getByRole("radio", { name: en.authoring_agree, exact: true })
      .click();
    await cast;
    await page.route("**/participant/onboarding/status", (route) =>
      route.fulfill({
        json: {
          status: "onboarding_required",
          nextStep: { kind: "email_updates", scope: "conversation" },
        },
      }),
    );
    const disagree = page.getByRole("radio", {
      name: en.authoring_disagree,
      exact: true,
    });
    await disagree.click();
    await expect(disagree).toBeChecked();
  } finally {
    pending.resolve(undefined);
  }
  await expect(
    page.getByRole("button", { name: en.participant_email_updates_decline }),
  ).toBeVisible();
  await expect(
    page.getByRole("radio", { checked: true, includeHidden: true }),
  ).toHaveCount(0);
  expect(casts).toBe(1);
});

test("a Mapping vote lets the same reader start writing, but submission checks again", async ({
  page,
  projectApi,
}) => {
  await prepareMappingCards({ page, projectApi });
  await provisionSignedInDevice(page);
  await mockParticipantWorkspace(page);
  await page.clock.install();
  let checks = 0;
  let voted = false;
  await page.route("**/participant/onboarding/status", (route) =>
    route.fulfill({
      json:
        ++checks === 1
          ? { status: "ready" }
          : {
              status: "onboarding_required",
              nextStep: { kind: "email_updates", scope: "conversation" },
            },
    }),
  );
  await page.route("**/participant/mapping/votes", (route) =>
    route.fulfill({
      json: voted
        ? [
            {
              opinionSlugId: "trees",
              sourceVersion: firstVersion,
              votingAction: "agree",
            },
          ]
        : [],
    }),
  );
  await page.route("**/vote/cast", (route) => {
    voted = true;
    return route.fulfill({ json: { success: true } });
  });
  await openInteractivePage({ page, path: "/activity/activity" });
  await expect.poll(() => checks).toBe(1);
  await expect(page.getByText("Plant more trees")).toBeVisible();
  await page.clock.fastForward(120_000);
  await page
    .getByRole("radio", { name: en.authoring_agree, exact: true })
    .click();
  await expect(page.getByText("Run more buses")).toBeVisible();
  await page
    .getByRole("button", { name: en.participant_statement_add })
    .click();
  const field = page.getByRole("textbox", { name: en.authoring_statement });
  await field.fill("Improve crossings.");
  expect(checks).toBe(1);
  await page
    .getByRole("button", { name: en.participant_statement_submit })
    .click();
  await expect(
    page.getByRole("button", { name: en.participant_email_updates_decline }),
  ).toBeVisible();
  expect(checks).toBe(2);
  await page.goBack();
  await expect(field).toHaveText("Improve crossings.");
});

test("reconnecting during an eligibility check uses the latest onboarding requirement", async ({
  page,
  projectApi,
}) => {
  const pending = Promise.withResolvers<undefined>();
  let checks = 0;
  await page.route("**/participant/onboarding/status", async (route) => {
    if (++checks === 1) {
      await pending.promise;
      await route.fulfill({ json: { status: "ready" } });
      return;
    }
    await route.fulfill({
      json: {
        status: "onboarding_required",
        nextStep: { kind: "email_updates", scope: "conversation" },
      },
    });
  });
  const { add } = await openMappingOnboarding({ page, projectApi });
  try {
    await expect.poll(() => checks).toBe(1);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
  } finally {
    pending.resolve(undefined);
  }
  await expect(
    page.getByRole("button", { name: en.participant_email_updates_decline }),
  ).toBeVisible();
  await page.goBack();
  await expect(add).toBeFocused();
  await expect(page.getByRole("textbox")).toHaveCount(0);
});

test("a merged guest draft keeps its publication check across close and resume", async ({
  page,
  projectApi,
}) => {
  const guestUserId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  let merged = false;
  await mockReturningLogin(page);
  await page.route("**/auth/session", (route) =>
    route.fulfill({
      json: merged ? signedInSession : { kind: "guest", userId: guestUserId },
    }),
  );
  await page.route("**/auth/signup/verify", (route) =>
    route.fulfill({
      json: {
        success: false,
        reason: "guest_review",
        attemptId: z
          .object({ attemptId: z.uuid() })
          .parse(route.request().postDataJSON()).attemptId,
      },
    }),
  );
  await page.route("**/auth/guest/outcome", (route) =>
    route.fulfill({
      json: {
        kind: "review",
        review: "a".repeat(64),
        counts: [{ category: "votes", transfer: 1, conflict: 0 }],
      },
    }),
  );
  await page.route("**/auth/guest/decide", (route) => {
    merged = true;
    return route.fulfill({
      json: { kind: "merged", guestUserId, userId: signedInSession.userId },
    });
  });
  await page.route("**/participant/onboarding/status", (route) =>
    route.fulfill({ json: { status: "ready" } }),
  );
  const { add } = await openMappingOnboarding({ page, projectApi });
  await page.getByRole("textbox").fill("Keep the footpath open.");
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: en.participant_statement_draft_save })
    .click();
  await page.route("**/participant/onboarding/status", (route) =>
    route.fulfill({
      json: merged
        ? { status: "ready" }
        : {
            status: "onboarding_required",
            nextStep: { kind: "account", purpose: "login" },
          },
    }),
  );
  const writes: string[] = [];
  await page.route("**/participant/mapping/opinion/publish", (route) => {
    const { newSourceVersion } = z
      .object({ newSourceVersion: z.uuid() })
      .parse(route.request().postDataJSON());
    writes.push(newSourceVersion);
    return route.abort();
  });
  let confirmed = false;
  await page.route("**/participant/mapping/opinion/outcome", (route) => {
    expect(route.request().postDataJSON()).toEqual({
      conversationSlugId: "activity",
      newSourceVersion: writes[0],
    });
    return route.fulfill({
      json: confirmed
        ? { published: true, opinionSlugId: "trees" }
        : { published: false },
    });
  });
  await add.click();
  await page
    .getByRole("button", { name: en.participant_statement_submit })
    .click();
  await completeEmailLogin({ page, labels: en });
  await page.getByRole("button", { name: en.auth_guest_merge }).click();
  const check = page.getByRole("button", {
    name: en.project_create_check_again,
  });
  await expect(check).toBeVisible();
  await page.keyboard.press("Escape");
  await add.click();
  confirmed = true;
  await check.click();
  await expect(
    page.getByText(en.participant_statement_published),
  ).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(
    await page.evaluate(
      (id) =>
        localStorage.getItem(
          `agora:participant:statement-draft:user:${id}:activity`,
        ),
      signedInSession.userId,
    ),
  ).toBeNull();
  await expect(add).toBeEnabled();
});

test("a writer can save, reopen and discard a Mapping draft after live closure", async ({
  page,
  projectApi,
}) => {
  const ready = Promise.withResolvers<undefined>();
  let checks = 0;
  await page.route("**/participant/onboarding/status", async (route) => {
    checks++;
    await ready.promise;
    await route.fulfill({ json: { status: "ready" } });
  });
  const { add } = await openMappingOnboarding({ page, projectApi });
  try {
    await expect(add).toHaveAttribute("aria-busy", "true");
    await expect(page.getByText(en.auth_session_checking)).toHaveCount(0);
  } finally {
    ready.resolve(undefined);
  }
  const field = page.getByRole("textbox", { name: en.authoring_statement });
  await field.fill("Keep the footpath open.");
  await closeMapping(projectApi);
  const submit = page.getByRole("button", {
    name: en.participant_statement_submit,
  });
  await expect(submit).toBeDisabled();
  await page
    .getByRole("button", { name: en.participant_statement_draft_save })
    .click();
  await expect(add).toBeFocused();
  await page.reload();
  await add.click();
  await expect(field).toHaveText("Keep the footpath open.");
  await expect(submit).toBeDisabled();
  const discard = en.participant_statement_draft_discard;
  await page.getByRole("button", { name: discard }).click();
  await page
    .getByRole("dialog", { name: discard })
    .getByRole("button", { name: discard })
    .click();
  await expect(add).toHaveCount(0);
  expect(checks).toBe(1);
});

test("publishing a Mapping statement reveals it even outside the first Discover page", async ({
  page,
  projectApi,
}) => {
  const opinion = mappingStatement({
    opinionSlugId: "trees",
    text: "Plant more trees",
  });
  await provisionSignedInDevice(page);
  await mockOpinionTarget({ page, opinion, isOwn: true });
  await page.route("**/participant/onboarding/status", (route) =>
    route.fulfill({ json: { status: "ready" } }),
  );
  const writes: unknown[] = [];
  const publication = Promise.withResolvers<undefined>();
  await page.route("**/participant/mapping/opinion/publish", async (route) => {
    writes.push(route.request().postDataJSON());
    await publication.promise;
    return route.fulfill({
      json: { success: true, opinionSlugId: opinion.opinionSlugId },
    });
  });
  await openMappingOnboarding({ page, projectApi });
  const editor = page.getByRole("dialog", {
    name: en.participant_statement_add,
  });
  await editor.getByRole("textbox").fill(opinion.opinion);
  await page.route("**/participant/onboarding/status", (route) =>
    route.fulfill({
      json: {
        status: "onboarding_required",
        nextStep: { kind: "email_updates", scope: "conversation" },
      },
    }),
  );
  await page.route("**/participant/onboarding/consent/save", (route) =>
    route.fulfill({
      json: { saved: true, participationStatus: { status: "ready" } },
    }),
  );
  const publish = editor.getByRole("button", {
    name: en.participant_statement_submit,
  });
  const decline = page.getByRole("button", {
    name: en.participant_email_updates_decline,
  });
  await publish.click();
  await expect(decline).toBeVisible();
  await page.goBack();
  await expect(editor.getByRole("textbox")).toContainText(opinion.opinion);
  expect(writes).toEqual([]);
  await publish.click();
  try {
    await decline.click();
    await expect(publish).toBeVisible();
    await expect(publish).toHaveAttribute("aria-busy", "true");
    await expect(
      page.getByText(en.participant_statement_published),
    ).toHaveCount(0);
  } finally {
    publication.resolve(undefined);
  }
  await expect(editor).toBeHidden();
  await expect(
    page.getByText(en.participant_statement_published),
  ).toBeVisible();
  const target = page.locator("[data-linked-opinion]");
  await expect(target).toContainText(opinion.opinion);
  await expect(target).toBeInViewport();
  await expect(target.getByRole("radio")).toHaveCount(3);
  expect(writes).toMatchObject([
    { opinionBody: expect.stringContaining(opinion.opinion) },
  ]);
});

test("Mapping writing tips share the composer and return to the unsent selection", async ({
  page,
  projectApi,
}) => {
  await page.route("**/participant/onboarding/status", (route) =>
    route.fulfill({ json: { status: "ready" } }),
  );
  const { add } = await openMappingOnboarding({ page, projectApi });
  const editor = page.getByRole("dialog", {
    name: en.participant_statement_add,
  });
  const field = editor.getByRole("textbox");
  await field.fill("Improve crossings.");
  await field.press("End");
  await field.press("ArrowLeft");
  const tips = editor.getByRole("button", {
    name: en.opinion_writing_tips_short,
  });
  await tips.press("Enter");
  const help = page.getByRole("dialog", { name: en.opinion_writing_tips });
  await expect(help.getByText(en.opinion_writing_example)).toBeVisible();
  await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(
    1,
  );
  await expect(help.getByRole("textbox")).toHaveCount(0);
  await expect(
    help.getByRole("button", { name: en.participant_statement_submit }),
  ).toHaveCount(0);
  const back = help.getByRole("button", { name: en.opinion_back_to_statement });
  await expect(back).toBeFocused();
  await back.press("Enter");
  await expect(field).toBeFocused();
  await tips.click();
  await page.keyboard.press("Escape");
  await expect(field).toBeFocused();
  await tips.click();
  await page.goBack();
  await expect(field).toBeFocused();
  await page.keyboard.insertText(" near schools");
  await expect(field).toHaveText("Improve crossings near schools.");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: en.editor_keep_editing }),
  ).toBeFocused();
  await page
    .getByRole("button", { name: en.participant_statement_draft_discard })
    .click();
  await add.click();
  await expect(field).toHaveText("");
});

test("QV onboarding submits the visitor's allocation against the signed ballot", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "qv";
  projectApi.allowSignedRead = true;
  await requireParticipantLogin(page);
  const allocation = { itemId: "item0", sourceVersion: firstVersion, votes: 1 };
  const writes: unknown[] = [];
  const response = {
    revision: 1,
    saved: {
      creditsSpent: 1,
      savedAt: "2026-01-08T12:00:00Z",
      allocations: [allocation],
    },
  };
  await page.route("**/participant/qv/read", (route) =>
    route.fulfill({
      json: {
        viewerId: route.request().headers().authorization
          ? signedInSession.userId
          : undefined,
        linkedGathering: false,
        isClosed: false,
        statementSetRevision: 0,
        allowOpposition: true,
        items: ["Trees", "Buses"].map((content, i) => ({
          slugId: `item${String(i)}`,
          displayContent: {
            status: "available",
            mode: "original",
            sourceVersion: firstVersion,
            content: { content },
            translationControl: null,
          },
        })),
        response: writes.length ? response : { revision: 0 },
      } satisfies PostApiV1ConversationParticipantQvReadResponse,
    }),
  );
  await page.route("**/prioritization/qv/save", (route) => {
    writes.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        success: true,
        response,
        loginStatus: {
          isKnown: true,
          isLoggedIn: true,
          isRegistered: true,
          userId: signedInSession.userId,
          credentials: { email: null, rarimo: null, phone: null },
        },
      },
    });
  });
  await openInteractivePage({ page, path: brandedActivity });
  await page.getByRole("button", { name: "Increase votes for: Trees" }).click();
  await page.getByRole("button", { name: en.participant_qv_submit }).click();
  await completeEmailLogin({ page, labels: en });
  await expect(page.getByText(en.participant_qv_submitted)).toBeVisible();
  await expect(
    page.getByRole("button", { name: en.participant_qv_withdraw }),
  ).toBeEnabled();
  expect(writes).toMatchObject([
    { expectedViewerId: signedInSession.userId, allocations: [allocation] },
  ]);

  // A requirement introduced after admission rejects an already sent edit.
  // Finishing that step must not silently retry the edit.
  const required = {
    status: "onboarding_required",
    nextStep: { kind: "email_updates", scope: "conversation" },
  } satisfies PostApiV1ConversationParticipantOnboardingStatusResponse;
  await page.route("**/participant/onboarding/status", (route) =>
    route.fulfill({ json: writes.length > 1 ? required : { status: "ready" } }),
  );
  await page.route("**/participant/onboarding/consent/save", (route) =>
    route.fulfill({
      json: { saved: true, participationStatus: { status: "ready" } },
    }),
  );
  await page.route("**/prioritization/qv/save", (route) => {
    if (writes.length === 2) return route.fallback();
    writes.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        success: false,
        reason: "email_update_choice_required",
        participationStatus: {
          status: "onboarding_required",
          nextStep: {
            kind: "email_updates",
            action: {
              operation: "set_conversation_preference",
              conversationSlugId: "activity",
              initialEnabled: false,
            },
          },
        },
      } satisfies PostApiV1PrioritizationQvSaveResponse,
    });
  });
  await page.getByRole("button", { name: "Increase votes for: Trees" }).click();
  const edit = page.getByRole("button", { name: en.participant_qv_edit });
  await edit.click();
  await page
    .getByRole("button", { name: en.participant_email_updates_decline })
    .click();
  await expect(page.getByText(en.authoring_action_failed)).toBeVisible();
  await expect(edit).toBeEnabled();
  expect(writes).toHaveLength(2);
  await page.route("**/participant/onboarding/status", (route) =>
    route.fulfill({ json: { status: "ready" } }),
  );
  response.revision = 2;
  response.saved.creditsSpent = 4;
  response.saved.allocations = [{ ...allocation, votes: 2 }];
  await edit.click();
  await expect.poll(() => writes.length).toBe(3);
});

test("QV keeps edits separate from a guest's confirmed ranking and hides facilitator-only results", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "qv";
  projectApi.allowSignedRead = true;
  const viewerId = "09c2a7e3-aa70-49fd-bec1-74ab970850b9";
  const ballot: PostApiV1ConversationParticipantQvReadResponse = {
    viewerId,
    linkedGathering: false,
    isClosed: false,
    statementSetRevision: 0,
    allowOpposition: true,
    items: Array.from({ length: 16 }, (_, index) => ({
      slugId: `item${String(index)}`,
      displayContent: {
        status: "available",
        mode: "original",
        sourceVersion: firstVersion,
        content: { content: `<p>Statement ${String(index)}</p>` },
        translationControl: null,
      },
    })),
    response: {
      revision: 1,
      saved: {
        creditsSpent: 5,
        savedAt: "2026-01-08T12:00:00.000Z",
        allocations: [
          { itemId: "item0", sourceVersion: firstVersion, votes: 2 },
          { itemId: "item1", sourceVersion: firstVersion, votes: -1 },
        ],
      },
    },
  };
  await page.route("**/auth/session", (route) =>
    route.fulfill({
      json: {
        kind: "guest",
        userId: viewerId,
      } satisfies PostApiV1AuthSessionResponse,
    }),
  );
  const command = z.object({ commandId: z.uuid() });
  const writes: string[] = [];
  let canConfirm = false;
  await page.route("**/participant/onboarding/status", (route) =>
    route.fulfill({
      json: {
        status: "ready",
      } satisfies PostApiV1ConversationParticipantOnboardingStatusResponse,
    }),
  );
  await page.route("**/prioritization/qv/save", async (route) => {
    writes.push(command.parse(route.request().postDataJSON()).commandId);
    await route.abort();
  });
  await page.route("**/participant/qv/read", async (route) => {
    expect(route.request().headers().authorization).toBeDefined();
    const receipt = command.safeParse(route.request().postDataJSON());
    if (!receipt.success) return route.fulfill({ json: ballot });
    expect(receipt.data.commandId).toBe(writes[0]);
    if (!canConfirm) return route.fulfill({ status: 503, json: {} });
    ballot.response = {
      revision: 2,
      saved: {
        creditsSpent: 10,
        savedAt: "2026-01-08T12:05:00.000Z",
        allocations: [
          { itemId: "item0", sourceVersion: firstVersion, votes: 3 },
          { itemId: "item1", sourceVersion: firstVersion, votes: -1 },
        ],
      },
    };
    await route.fulfill({
      json: {
        ...ballot,
        confirmedRevision: 2,
      } satisfies PostApiV1ConversationParticipantQvReadResponse,
    });
  });
  await page.route("**/participant/qv/results", (route) =>
    route.fulfill({
      json: {
        status: "restricted",
        reason: "facilitators_only",
      } satisfies PostApiV1ConversationParticipantQvResultsResponse,
    }),
  );
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(brandedActivity);
  const main = page.getByRole("main");
  const editor = main.getByRole("region", { name: en.draft_preview_qv });
  await expect(editor.getByText("Credits left: 95 / 100")).toBeVisible();
  await expect(editor.getByRole("listitem")).toHaveCount(16);
  await expect(editor.locator("time, img")).toHaveCount(0);
  await expect(
    editor.getByText(en.participant_seed_item, { exact: true }),
  ).toHaveCount(0);
  await expect(
    main.getByRole("combobox", { name: en.polis_filter_title }),
  ).toHaveCount(0);
  await expect(
    main.getByRole("button", { name: en.participant_statement_add }),
  ).toHaveCount(0);
  await editor.getByRole("listitem").first().scrollIntoViewIfNeeded();
  const footer = editor.locator("footer");
  await expect
    .poll(async () =>
      Math.abs(
        (await main.evaluate((el) => el.getBoundingClientRect().bottom)) -
          (await footer.evaluate((el) => el.getBoundingClientRect().bottom)),
      ),
    )
    .toBeLessThan(1);
  await main.evaluate((el) => {
    el.scrollTo(0, el.scrollHeight);
  });
  await expect
    .poll(
      async () =>
        (await editor
          .getByRole("listitem")
          .last()
          .evaluate((el) => el.getBoundingClientRect().bottom)) -
        (await footer.evaluate((el) => el.getBoundingClientRect().top)),
    )
    .toBeLessThanOrEqual(0);
  await editor
    .getByRole("button", {
      name: "Increase votes for: Statement 0",
      exact: true,
    })
    .press("Enter");
  await expect(editor.getByText("Credits left: 90 / 100")).toBeVisible();
  await main
    .getByRole("link", { name: en.draft_preview_analysis, exact: true })
    .click();
  await expect(
    main.getByText(en.comparison_analysis_community, { exact: true }),
  ).toHaveCount(0);
  const personal = main.getByRole("region", {
    name: en.comparison_analysis_personal,
    exact: true,
  });
  await expect(personal.getByRole("listitem")).toHaveCount(2);
  await expect(
    personal.getByRole("button", { name: en.abuse_actions }),
  ).toHaveCount(2);
  await expect(personal.getByRole("listitem").first()).toContainText(
    "Votes: +2",
  );
  await expect(personal.getByRole("listitem").last()).toContainText(
    "Votes: -1",
  );
  await page.goBack();
  await expect(editor.getByText("Credits left: 90 / 100")).toBeVisible();
  const edit = editor.getByRole("button", { name: en.participant_qv_edit });
  await edit.click();
  await expect(editor.getByText(en.participant_qv_unknown)).toBeVisible();
  canConfirm = true;
  await editor.getByRole("button", { name: en.org_check_again }).click();
  await expect(
    editor.getByRole("button", { name: en.participant_qv_withdraw }),
  ).toBeEnabled();
  await expect(edit).toBeDisabled();
  expect(writes).toHaveLength(1);
  await editor
    .getByRole("button", {
      name: "Increase votes for: Statement 0",
      exact: true,
    })
    .click();
  await expect(editor.getByText("Credits left: 83 / 100")).toBeVisible();
  projectApi.conversationClosed = ballot.isClosed = true;
  await page.reload();
  await expect(editor.getByText("Credits left: 90 / 100")).toBeVisible();
  await expect(
    editor.getByRole("button", {
      name: "Increase votes for: Statement 0",
      exact: true,
    }),
  ).toBeDisabled();
});

function getActivityStreams(projectApi: ProjectApi) {
  return [...projectApi.streams]
    .filter(([, topics]) => topics.includes("conversation:activity"))
    .map(([stream]) => stream);
}

test("QV keeps unavailable ballot slots separate from erased results and their tallies", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "qv";
  projectApi.allowSignedRead = true;
  await provisionSignedInDevice(page);
  const ballot: PostApiV1ConversationParticipantQvReadResponse = {
    viewerId: signedInSession.userId,
    linkedGathering: false,
    isClosed: false,
    statementSetRevision: 0,
    allowOpposition: true,
    items: ["Trees", "Buses", "Schools"].map((content, index) => ({
      slugId: `item${String(index)}`,
      displayContent: {
        status: "available",
        mode: "original",
        sourceVersion: firstVersion,
        content: { content: `<p>${content}</p>` },
        translationControl: null,
      },
    })),
    response: { revision: 0 },
  };
  let ballotAvailable = false;
  await page.route("**/participant/qv/read", (route) =>
    ballotAvailable
      ? route.fulfill({ json: ballot })
      : route.fulfill({ status: 503 }),
  );
  await page.route("**/participant/qv/results", (route) =>
    route.fulfill({
      json: {
        status: "ready",
        generation: 1,
        calculationId: firstVersion,
        capturedAt: "2026-01-08T12:00:00.000Z",
        participantCount: 3,
        items: [
          {
            itemSlugId: "item1",
            rank: 1,
            sourceVersion: firstVersion,
            displayContent: {
              status: "available",
              mode: "original",
              sourceVersion: firstVersion,
              content: { content: "" },
              translationControl: null,
            },
            supportUnits: 5,
            oppositionUnits: 1,
            netUnits: 4,
            supportingParticipantCount: 2,
            opposingParticipantCount: 1,
          },
        ],
      } satisfies PostApiV1ConversationParticipantQvResultsResponse,
    }),
  );
  await page.goto("/activity/activity");
  const ballotRetry = page
    .getByRole("main")
    .getByRole("button", { name: en.auth_retry, exact: true });
  await expect(ballotRetry).toHaveAccessibleDescription(
    en.participant_ballot_load_failed,
  );
  ballotAvailable = true;
  await ballotRetry.press("Enter");
  const rows = page
    .getByRole("region", { name: en.draft_preview_qv })
    .getByRole("listitem");
  await expect(rows.nth(1)).toContainText("Buses");
  await expect.poll(() => getActivityStreams(projectApi)).toHaveLength(1);
  const increase = rows.getByRole("button", { name: /Increase votes/ });
  await increase.first().click();
  await increase.nth(1).click();
  ballot.items.splice(1, 1);
  for (const stream of getActivityStreams(projectApi))
    stream.write(
      `event: conversation_qv_stats_updated\ndata: ${JSON.stringify({
        conversationSlugId: "activity",
        qvStatsRevision: 1,
        participantCount: 3,
      })}\n\n`,
    );
  await expect(rows.nth(1)).toContainText(en.participant_statement_unavailable);
  await expect(rows.nth(1).getByRole("button", { disabled: true })).toHaveCount(
    2,
  );
  await expect(rows.nth(2)).toContainText("Schools");
  const submit = page.getByRole("button", { name: en.participant_qv_submit });
  await expect(submit).toBeDisabled();
  await page.getByRole("button", { name: en.participant_qv_review }).click();
  await expect(submit).toBeEnabled();
  projectApi.conversationClosed = ballot.isClosed = true;
  const localizedResults = page.waitForRequest(
    (request) =>
      request.url().endsWith("/participant/qv/results") &&
      request.headers()["accept-language"] === "fr" &&
      !!request.headers().authorization,
  );
  await page.goto("/fr/activity/activity?tab=analysis&view=ranking");
  await localizedResults;
  const deleted = page
    .getByRole("listitem")
    .filter({ hasText: fr.statement_deleted });
  await expect(deleted).toContainText("+4");
  await expect(deleted.locator("time, img, button")).toHaveCount(0);
});

async function closeMapping(projectApi: ProjectApi) {
  await expect.poll(() => projectApi.streams.size).toBe(1);
  projectApi.conversationClosed = true;
  for (const stream of projectApi.streams.keys()) {
    stream.write(
      `event: conversation_settings_updated\ndata: ${JSON.stringify({
        conversationSlugId: "activity",
        settings: {
          isIndexed: true,
          isClosed: true,
          participationMode: "guest",
          aiLabelingEnabled: false,
          presentation: {
            conversationType: "polis",
            votingPresentation: "list",
          },
          preferredOpinionGroupCount: null,
        },
        timestamp: Date.now(),
      })}\n\n`,
    );
  }
}

test("the open activity rereads its current settings after close and after a missed reopen", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  await page.goto("/fr/activity/activity");
  const header = page.getByRole("main").locator("header").first();
  await expect(
    header.getByText(fr.conversation_status_open, { exact: true }),
  ).toBeVisible();
  const openedAt = await page.evaluate(() => performance.timeOrigin);
  await closeMapping(projectApi);
  await expect(
    header.getByText(fr.conversation_status_closed, { exact: true }),
  ).toBeVisible();

  projectApi.conversationClosed = false;
  for (const stream of projectApi.streams.keys()) stream.end();
  await expect(
    header.getByText(fr.conversation_status_open, { exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(openedAt);
});

for (const comparisonMethod of ["pairwise", "bws"] as const) {
  const earlier = {
    best: "item0",
    worst: "item1",
    set:
      comparisonMethod === "bws"
        ? ["item0", "item1", "item4"]
        : ["item0", "item1"],
  };
  const later = { best: "item2", worst: "item3", set: ["item2", "item3"] };
  const revised =
    comparisonMethod === "bws"
      ? { ...earlier, best: "item4" }
      : { ...earlier, best: earlier.worst, worst: earlier.best };
  function comparisonBallot(
    answers: (typeof earlier)[],
  ): PostApiV1ConversationParticipantComparisonsReadResponse {
    return {
      comparisonMethod,
      linkedGathering: false,
      revision: (answers.length === 2
        ? "a"
        : answers.length
          ? "b"
          : "c"
      ).repeat(64),
      items: ["Trees", "Buses", "Parks", "Libraries", "Gardens"].map(
        (content, i) => ({
          slugId: `item${String(i)}`,
          mine: false,
          identity: { kind: "seed", createdAt: "2026-01-08T12:00:00.000Z" },
          displayContent: {
            status: "available",
            mode: "original",
            content: { content: `<p>${content}</p>` },
            sourceVersion: firstVersion,
            translationControl: null,
          },
        }),
      ),
      history: answers.map((answer, position) => ({ answer, position })),
      answerCount: answers.length,
      next: [],
      progress: 100,
      ranking: null,
      operationConfirmed: false,
      statementConfirmed: false,
    };
  }

  async function prepareOpenComparisons({
    page,
    projectApi,
    initial,
    loginRequired = false,
  }: {
    page: Page;
    projectApi: ProjectApi;
    initial: PostApiV1ConversationParticipantComparisonsReadResponse;
    loginRequired?: boolean;
  }) {
    projectApi.conversationType = "prioritizing";
    projectApi.comparisonMethod = comparisonMethod;
    projectApi.allowSignedRead = true;
    if (loginRequired) await requireParticipantLogin(page);
    else {
      await provisionSignedInDevice(page);
      await page.route("**/participant/onboarding/status", (route) =>
        route.fulfill({ json: { status: "ready" } }),
      );
    }
    const writes: unknown[] = [];
    await page.route("**/participant/comparisons/read", (route) =>
      route.fulfill({
        json: writes.length
          ? {
              ...comparisonBallot([writes.length === 1 ? earlier : revised]),
              revision: (writes.length === 1 ? "d" : "e").repeat(64),
              operationConfirmed: true,
              next: later.set,
            }
          : initial,
      }),
    );
    await page.route("**/participant/comparisons/change", (route) => {
      writes.push(route.request().postDataJSON());
      return route.fulfill({ json: { success: true } });
    });
    return writes;
  }

  test(`${comparisonMethod} onboarding submits the selected comparison once after login`, async ({
    page,
    projectApi,
  }) => {
    const writes = await prepareOpenComparisons({
      page,
      projectApi,
      loginRequired: true,
      initial: { ...comparisonBallot([]), next: earlier.set },
    });
    const submission = Promise.withResolvers<undefined>();
    await page.route("**/participant/comparisons/change", async (route) => {
      await submission.promise;
      await route.fallback();
    });
    await openInteractivePage({ page, path: "/activity/activity" });
    await page
      .getByRole("radio", {
        name: comparisonMethod === "bws" ? /Most: Trees/ : /Trees/,
      })
      .click();
    if (comparisonMethod === "bws")
      await page.getByRole("radio", { name: /Least: Buses/ }).click();
    try {
      await completeEmailLogin({ page, labels: en });
      await expect(
        page.getByText(en.participant_comparison_saving),
      ).toBeVisible();
      await expect(page.getByRole("radio", { checked: true })).toHaveCount(
        comparisonMethod === "bws" ? 2 : 1,
      );
    } finally {
      submission.resolve(undefined);
    }
    await expect(page.getByText("Parks", { exact: true })).toBeVisible();
    expect(writes).toMatchObject([{ position: 0, answer: earlier }]);
  });

  if (process.env.PROFILE_READS === "1") {
    test(`profile reads: ${comparisonMethod} turn`, async ({
      page,
      projectApi,
    }) => {
      await mockParticipantWorkspace(page);
      const writes = await prepareOpenComparisons({
        page,
        projectApi,
        initial: { ...comparisonBallot([]), next: earlier.set },
      });
      await page.route("**/participant/comparisons/report", (route) =>
        route.fulfill({
          json: {
            kind: "report",
            method: comparisonMethod,
            isClosed: false,
            checkpoints: [],
          } satisfies PostApiV1ConversationParticipantComparisonsReportResponse,
        }),
      );
      await openInteractivePage({ page, path: "/activity/activity" });
      const first = page.getByRole("radio", {
        name: comparisonMethod === "bws" ? /Most: Trees/ : /Trees/,
      });
      await expect(first).toBeEnabled();
      await observeApi({
        page,
        phase: `${comparisonMethod}/answer`,
        async run() {
          await first.click();
          if (comparisonMethod === "bws")
            await page.getByRole("radio", { name: /Least: Buses/ }).click();
          await expect(page.getByText("Parks", { exact: true })).toBeVisible();
        },
      });
      expect(writes).toMatchObject([{ position: 0, answer: earlier }]);
    });
  }

  test(`${comparisonMethod} checks the same receipt after a lost reply without repeating the vote`, async ({
    page,
    projectApi,
  }) => {
    const initial = { ...comparisonBallot([]), next: earlier.set };
    await prepareOpenComparisons({ page, projectApi, initial });
    await openInteractivePage({ page, path: "/activity/activity" });
    const first = page.getByRole("radio", {
      name: comparisonMethod === "bws" ? /Most: Trees/ : /Trees/,
    });
    await expect(first).toBeEnabled();
    const writes: string[] = [];
    const checks: string[] = [];
    const receipt = z.object({ operationId: z.uuid() });
    let confirmed = false;
    await page.route("**/participant/comparisons/change", (route) => {
      writes.push(receipt.parse(route.request().postDataJSON()).operationId);
      return route.abort();
    });
    await page.route("**/participant/comparisons/read", (route) => {
      const { operationId } = receipt
        .partial()
        .parse(route.request().postDataJSON());
      if (operationId) {
        checks.push(operationId);
        if (!confirmed) return route.fulfill({ status: 503 });
      }
      if (!confirmed) return route.fulfill({ json: initial });
      return route.fulfill({
        json: {
          ...comparisonBallot([earlier]),
          revision: "d".repeat(64),
          operationConfirmed: operationId === writes[0],
          next: later.set,
        },
      });
    });
    await first.click();
    if (comparisonMethod === "bws")
      await page.getByRole("radio", { name: /Least: Buses/ }).click();
    const retry = page.getByRole("button", {
      name: en.org_check_again,
      exact: true,
    });
    await retry.click();
    await expect(retry).toBeEnabled();
    confirmed = true;
    await retry.click();
    await expect(page.getByText("Parks", { exact: true })).toBeVisible();
    expect(writes).toHaveLength(1);
    expect(checks.length).toBeGreaterThanOrEqual(3);
    expect(new Set(checks)).toEqual(new Set(writes));
  });

  test(`${comparisonMethod} keeps a choice removed during vote confirmation disabled until Next`, async ({
    page,
    projectApi,
  }) => {
    const initial = { ...comparisonBallot([]), next: earlier.set };
    const writes = await prepareOpenComparisons({ page, projectApi, initial });
    await openInteractivePage({ page, path: "/activity/activity" });
    await expect(page.getByText("Trees", { exact: true })).toBeVisible();
    await page.route("**/participant/comparisons/read", (route) =>
      route.fulfill({
        json: {
          ...initial,
          operationConfirmed: true,
          answerCount: 1,
          revision: "d".repeat(64),
          items: initial.items.slice(1),
          next: later.set,
        },
      }),
    );
    await page
      .getByRole("radio", {
        name: comparisonMethod === "bws" ? /Most: Trees/ : /Trees/,
      })
      .click();
    if (comparisonMethod === "bws")
      await page.getByRole("radio", { name: /Least: Buses/ }).click();
    await expect(
      page.getByText(en.participant_statement_unavailable),
    ).toBeVisible();
    await expect(page.getByText("Trees", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Buses", { exact: true })).toBeVisible();
    await expect(page.getByRole("radio", { disabled: true })).toHaveCount(
      comparisonMethod === "pairwise" ? 2 : 6,
    );
    await page
      .getByRole("button", { name: en.authoring_next, exact: true })
      .click();
    await expect(page.getByText("Parks", { exact: true })).toBeVisible();
    await expect(page.getByRole("radio").first()).toBeEnabled();
    expect(writes).toHaveLength(1);
  });

  test(`${comparisonMethod} keeps the original date in details when deletion is confirmed after a live refresh`, async ({
    page,
    projectApi,
  }) => {
    const initial = {
      ...comparisonBallot([earlier]),
      next: ["item0", "item2"],
    };
    const createdAt = "2026-01-08T12:00:00.000Z";
    initial.items[0].identity = {
      kind: "submitted",
      participant: { username: "river" },
      createdAt,
    };
    initial.items[0].mine = true;
    await prepareOpenComparisons({ page, projectApi, initial });
    await page.route("**/participant/statement/remove", async (route) => {
      initial.items.shift();
      initial.history = [];
      initial.answerCount = 0;
      initial.next = later.set;
      initial.revision = "d".repeat(64);
      const read = page.waitForResponse("**/participant/comparisons/read");
      for (const stream of projectApi.streams.keys())
        stream.write(
          `event: comparison_items_updated\ndata: ${JSON.stringify({ conversationSlugId: "activity", timestamp: Date.now() })}\n\n`,
        );
      await read;
      await route.fulfill({ json: { deleted: true } });
    });
    await openInteractivePage({ page, path: "/activity/activity" });
    await expect.poll(() => projectApi.streams.size).toBe(1);
    const details = page.getByRole("button", { name: en.common_view_details });
    await details.first().click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: en.abuse_actions })
      .click();
    await page
      .getByRole("menuitem", { name: en.authoring_delete_statement })
      .click();
    await page
      .getByRole("button", { name: en.authoring_delete_statement, exact: true })
      .click();
    await expect(
      page.getByText(en.statement_deleted, { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Trees", { exact: true })).toHaveCount(0);
    await details.first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(en.statement_deleted_account)).toBeVisible();
    await expect(dialog.locator("time")).toHaveAttribute("datetime", createdAt);
    await page.keyboard.press("Escape");
    await page
      .getByRole("button", { name: en.authoring_next, exact: true })
      .click();
    await expect(page.getByText("Parks", { exact: true })).toBeVisible();
  });

  test(`${comparisonMethod} allows a quick correction even if the first answer has already saved`, async ({
    page,
    projectApi,
  }) => {
    const writes = await prepareOpenComparisons({
      page,
      projectApi,
      initial: { ...comparisonBallot([]), next: earlier.set },
    });
    await page.clock.install();
    await openInteractivePage({ page, path: "/activity/activity" });
    const first = page.getByRole("radio", {
      name: comparisonMethod === "bws" ? /Most: Trees/ : /Trees/,
    });
    await expect(first).toBeEnabled();
    await page.clock.pauseAt(
      new Date(await page.evaluate(() => Date.now() + 1000)),
    );
    const saved = page.waitForResponse("**/participant/comparisons/read");
    await first.click();
    if (comparisonMethod === "bws")
      await page.getByRole("radio", { name: /Least: Buses/ }).click();
    await saved;
    await page.clock.runFor(600);
    const replacement = page.getByRole("radio", {
      name: comparisonMethod === "bws" ? /Most: Gardens/ : /Buses/,
    });
    await replacement.click();
    await expect
      .poll(() => writes)
      .toMatchObject([
        { position: 0, answer: earlier },
        { position: 0, answer: revised },
      ]);
    await page.clock.runFor(500);
    await expect(replacement).toBeChecked();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.clock.resume();
    await expect(page.getByText("Parks", { exact: true })).toBeVisible();
    await page
      .getByRole("button", { name: en.authoring_previous, exact: true })
      .click();
    await expect(replacement).toBeChecked();
    await first.click();
    if (comparisonMethod === "bws")
      await expect(
        page.getByRole("button", { name: en.conversation_settings_save }),
      ).toBeEnabled();
    else
      await expect(
        page.getByRole("dialog", {
          name: en.participant_comparison_change_title,
        }),
      ).toBeVisible();
    expect(writes).toHaveLength(2);
  });

  test(`a restricted ${comparisonMethod} voter can only withdraw a saved answer`, async ({
    page,
    projectApi,
  }) => {
    projectApi.participationRestriction = "all";
    const writes = await prepareOpenComparisons({
      page,
      projectApi,
      initial: comparisonBallot([earlier, later]),
    });
    await page.route("**/participant/onboarding/status", (route) =>
      route.fulfill({ status: 403 }),
    );
    await openInteractivePage({ page, path: "/activity/activity" });
    await expect(
      page.getByText(en.participant_moderation_notice_all),
    ).toBeVisible();
    await page
      .getByRole("button", { name: en.authoring_previous, exact: true })
      .click();
    await expect(
      page.getByRole("radio", { checked: false }).first(),
    ).toBeDisabled();
    await page.getByRole("radio", { checked: true }).first().press("Space");
    const dialog = page.getByRole("dialog", {
      name: en.participant_comparison_withdraw_title,
    });
    await dialog.getByRole("button", { name: en.auth_confirm }).click();
    await expect
      .poll(() => writes)
      .toMatchObject([{ position: 1, answer: null }]);
    await expect(dialog).toBeHidden();
  });

  test(`open ${comparisonMethod} preserves independent answers and confirms withdrawals`, async ({
    page,
    projectApi,
  }) => {
    const writes = await prepareOpenComparisons({
      page,
      projectApi,
      initial: comparisonBallot([earlier, later]),
    });
    await openInteractivePage({ page, path: "/activity/activity" });
    const previous = page.getByRole("button", {
      name: en.authoring_previous,
      exact: true,
    });
    await previous.click();
    await expect(page.getByText("Parks", { exact: true })).toBeVisible();
    await previous.click();
    await expect(page.getByText("Trees", { exact: true })).toBeVisible();
    const replacement = page.getByRole("radio", {
      name: comparisonMethod === "bws" ? /Most: Gardens/ : /Buses/,
    });
    await replacement.press("Space");
    const change = page.getByRole("dialog", {
      name: en.participant_comparison_change_title,
    });
    if (comparisonMethod === "bws") {
      await expect(change).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: en.authoring_next, exact: true }),
      ).toBeDisabled();
      await page
        .getByRole("button", { name: en.project_create_cancel, exact: true })
        .press("Enter");
      await expect(
        page.getByRole("group").filter({ has: replacement }),
      ).toBeFocused();
    } else {
      await expect(change).not.toContainText(
        en.participant_comparison_conflicts.replace("{count}", "1"),
      );
      await change
        .getByRole("button", { name: en.project_create_cancel })
        .click();
    }
    await expect(replacement).not.toBeChecked();
    await expect(
      page.getByRole("radio", { name: /Trees/, checked: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: en.authoring_next, exact: true })
      .click();
    await expect(page.getByText("Parks", { exact: true })).toBeVisible();
    if (comparisonMethod === "bws")
      await page
        .getByRole("button", {
          name: en.participant_comparison_withdraw,
          exact: true,
        })
        .click();
    else
      await page.getByRole("radio", { checked: true }).first().press("Space");
    const withdraw = page.getByRole("dialog", {
      name: en.participant_comparison_withdraw_title,
    });
    await expect(withdraw).toContainText(
      en.participant_comparison_withdraw_help,
    );
    expect(writes).toHaveLength(0);
    await withdraw.getByRole("button", { name: en.auth_confirm }).click();
    await expect
      .poll(() => writes)
      .toMatchObject([{ position: 1, answer: null, discardCount: 0 }]);
    await expect(withdraw).toBeHidden();
    await previous.click();
    await replacement.click();
    if (comparisonMethod === "bws")
      await page
        .getByRole("button", { name: en.conversation_settings_save })
        .click();
    else await change.getByRole("button", { name: en.auth_confirm }).click();
    await expect
      .poll(() => writes.at(1))
      .toMatchObject({
        position: 0,
        answer: revised,
        discardCount: 0,
      });
    await expect(page.getByText("Parks", { exact: true })).toBeVisible();
  });

  if (comparisonMethod === "bws") {
    test("BWS keeps incomplete edits local and restores navigation on mobile", async ({
      page,
      projectApi,
    }) => {
      await page.setViewportSize({ width: 360, height: 720 });
      const writes = await prepareOpenComparisons({
        page,
        projectApi,
        initial: comparisonBallot([later, earlier]),
      });
      await openInteractivePage({ page, path: "/ar/activity/activity" });
      const previous = page.getByRole("button", {
        name: ar.authoring_previous,
        exact: true,
      });
      const next = page.getByRole("button", {
        name: ar.authoring_next,
        exact: true,
      });
      await previous.click();
      const most = page.getByRole("radio", {
        name: ar.authoring_most_choice.replace("{text}", "Trees"),
      });
      await expect(most).toBeChecked();
      await most.press("Space");
      const save = page.getByRole("button", {
        name: ar.conversation_settings_save,
      });
      await expect(save).toBeDisabled();
      await expect(previous).toBeDisabled();
      await expect(next).toBeDisabled();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(360);
      await most.click();
      await expect(save).toHaveCount(0);
      await expect(previous).toBeEnabled();
      await expect(next).toBeEnabled();
      await next.click();
      await expect(
        page.getByText(ar.participant_comparison_complete),
      ).toBeVisible();
      expect(writes).toHaveLength(0);
    });
  } else {
    test("a recovered pairwise edit can remove an earlier conflict and finish the ranking", async ({
      page,
      projectApi,
    }) => {
      const treesOverParks = {
        best: "item0",
        worst: "item2",
        set: ["item0", "item2"],
      };
      const busesOverParks = {
        best: "item1",
        worst: "item2",
        set: ["item1", "item2"],
      };
      const parksOverBuses = {
        ...busesOverParks,
        best: "item2",
        worst: "item1",
      };
      const initial = comparisonBallot([
        revised,
        treesOverParks,
        busesOverParks,
      ]);
      const writes = await prepareOpenComparisons({
        page,
        projectApi,
        initial,
      });
      await page.route("**/participant/comparisons/change", (route) => {
        writes.push(route.request().postDataJSON());
        return route.abort();
      });
      await page.route("**/participant/comparisons/read", (route) =>
        route.fulfill({
          json: writes.length
            ? {
                ...comparisonBallot([revised, parksOverBuses]),
                operationConfirmed: true,
                ranking: ["item2", "item1", "item0"],
              }
            : initial,
        }),
      );
      await openInteractivePage({ page, path: "/activity/activity" });
      const previous = page.getByRole("button", {
        name: en.authoring_previous,
        exact: true,
      });
      await previous.click();
      await page.getByRole("radio", { name: /Parks/ }).click();
      const dialog = page.getByRole("dialog", {
        name: en.participant_comparison_change_title,
      });
      await expect(dialog).toContainText(
        en.participant_comparison_conflicts.replace("{count}", "1"),
      );
      await dialog.getByRole("button", { name: en.auth_confirm }).click();
      await expect(
        page.getByText(en.participant_comparison_complete),
      ).toBeVisible();
      await previous.click();
      await expect(page.getByRole("radio", { name: /Parks/ })).toBeChecked();
      expect(writes).toMatchObject([
        { position: 2, answer: parksOverBuses, discardCount: 1 },
      ]);
    });
  }

  test(`${comparisonMethod} confirms only conflicts and advances to the preserved answer`, async ({
    page,
    projectApi,
  }) => {
    const bws = comparisonMethod === "bws";
    const first = bws
      ? { ...earlier, set: [...earlier.set, "item2"] }
      : earlier;
    const edited = { ...revised, set: first.set };
    const kept = bws
      ? later
      : { best: "item0", worst: "item2", set: ["item0", "item2"] };
    const other = bws ? "item4" : "item1";
    const conflict = { best: "item2", worst: other, set: ["item2", other] };
    const initial = comparisonBallot([first, kept, conflict]);
    const writes = await prepareOpenComparisons({ page, projectApi, initial });
    await page.route("**/participant/comparisons/read", (route) =>
      route.fulfill({
        json: writes.length
          ? {
              ...comparisonBallot([edited, kept]),
              operationConfirmed: true,
              next: ["item1", "item3"],
              progress: 80,
            }
          : initial,
      }),
    );
    await openInteractivePage({ page, path: "/activity/activity" });
    const previous = page.getByRole("button", {
      name: en.authoring_previous,
      exact: true,
    });
    await previous.click();
    await expect(
      page.getByRole("radio", { name: /Parks/, checked: true }),
    ).toBeVisible();
    await previous.click();
    await expect(
      page.getByRole("radio", {
        name: bws ? /Least: Libraries/ : /Trees/,
        checked: true,
      }),
    ).toBeVisible();
    await previous.click();
    await page
      .getByRole("radio", { name: bws ? /Most: Gardens/ : /Buses/ })
      .click();
    if (bws) {
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page
        .getByRole("button", { name: en.conversation_settings_save })
        .click();
    }
    const dialog = page.getByRole("dialog", {
      name: en.participant_comparison_change_title,
    });
    await expect(dialog).toContainText(
      en.participant_comparison_conflicts.replace("{count}", "1"),
    );
    expect(writes).toHaveLength(0);
    await dialog.getByRole("button", { name: en.auth_confirm }).click();
    await expect(
      page.getByRole("radio", {
        name: bws ? /Least: Libraries/ : /Trees/,
        checked: true,
      }),
    ).toBeVisible();
    expect(writes).toMatchObject([
      { position: 0, answer: edited, discardCount: 1 },
    ]);
    await page
      .getByRole("button", { name: en.authoring_next, exact: true })
      .click();
    await expect(page.getByText("Buses", { exact: true })).toBeVisible();
    await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  });

  test(`closed ${comparisonMethod} withdrawal preserves the next answer after a lost reply`, async ({
    page,
    projectApi,
  }) => {
    projectApi.conversationType = "prioritizing";
    projectApi.comparisonMethod = comparisonMethod;
    projectApi.conversationClosed = true;
    projectApi.allowSignedRead = true;
    await provisionSignedInDevice(page);
    const writes: unknown[] = [];
    const checks: unknown[] = [];
    await page.route("**/participant/comparisons/read", (route) => {
      const answers = [earlier, later].slice(writes.length);
      return route.fulfill({ json: comparisonBallot(answers) });
    });
    await page.route("**/vote/withdraw/status", (route) =>
      route.fulfill({ json: { available: true, closeEpoch: firstVersion } }),
    );
    await page.route("**/vote/withdraw", (route) => {
      writes.push(route.request().postDataJSON());
      return route.abort("connectionreset");
    });
    await page.route("**/vote/withdraw/outcome", (route) => {
      checks.push(route.request().postDataJSON());
      return route.fulfill({ json: { withdrawn: checks.length > 1 } });
    });
    await openInteractivePage({ page, path: "/activity/activity" });
    const previous = page.getByRole("button", {
      name: en.authoring_previous,
      exact: true,
    });
    await previous.click();
    await expect(page.getByText("Parks", { exact: true })).toBeVisible();
    await previous.click();
    await expect(page.getByText("Trees", { exact: true })).toBeVisible();
    const selected = page.getByRole("radio", { checked: true });
    await expect(selected.first()).toBeEnabled();
    await expect(
      page.getByRole("radio", { checked: false }).first(),
    ).toBeDisabled();
    await selected.first().press("Space");
    const dialog = page.getByRole("dialog", {
      name: en.participant_comparison_withdraw_title,
    });
    const confirm = dialog.getByRole("button", { name: en.auth_confirm });
    await confirm.click();
    await dialog
      .getByRole("button", { name: en.project_create_check_again })
      .click();
    await expect(dialog).toBeHidden();
    await expect(selected).toHaveCount(0);
    await expect(page.getByRole("radio").first()).toBeDisabled();
    await expect(
      page.getByRole("group", {
        name:
          comparisonMethod === "bws"
            ? en.participant_comparison_bws_prompt
            : en.participant_comparison_pairwise_prompt,
        exact: true,
      }),
    ).toBeFocused();
    await page
      .getByRole("button", { name: en.authoring_next, exact: true })
      .click();
    await expect(page.getByText("Parks", { exact: true })).toBeVisible();
    await expect(selected.first()).toBeEnabled();
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      target: { kind: "comparison", position: 0, revision: "a".repeat(64) },
    });
    expect(checks).toEqual([writes[0], writes[0]]);
    await selected.last().click();
    await confirm.click();
    await expect(dialog).toBeHidden();
    await expect(selected).toHaveCount(0);
    expect(writes).toHaveLength(2);
    expect(writes[1]).toMatchObject({
      target: { kind: "comparison", position: 0, revision: "b".repeat(64) },
    });
    expect(checks.at(-1)).toEqual(writes[1]);
  });

  test(`${comparisonMethod} shows attribution and Report only in statement details`, async ({
    page,
    projectApi,
  }) => {
    projectApi.conversationType = "prioritizing";
    projectApi.comparisonMethod = comparisonMethod;
    projectApi.allowSignedRead = true;
    await page.setViewportSize({ width: 390, height: 815 });
    await page.clock.setFixedTime(new Date("2026-01-08T14:00:00Z"));
    const createdAt = "2026-01-08T12:00:00.000Z";
    const statement = "Keep the public library open on Sundays.";
    const ballot: PostApiV1ConversationParticipantComparisonsReadResponse = {
      comparisonMethod,
      linkedGathering: false,
      revision: "a".repeat(64),
      items: [statement, "Run a late bus."].map((content, index) => ({
        slugId: `item${String(index)}`,
        mine: false,
        identity: {
          kind: "submitted",
          participant:
            index === 0
              ? { username: "riverside_team" }
              : { label: "anonymous" },
          createdAt,
        },
        displayContent: {
          status: "available",
          mode: "original",
          content: { content: `<p>${content}</p>` },
          sourceVersion: firstVersion,
          translationControl: null,
        },
      })),
      history: [],
      answerCount: 0,
      next: ["item0", "item1"],
      progress: 0,
      ranking: null,
      operationConfirmed: false,
      statementConfirmed: false,
    };
    await page.route("**/auth/session", (route) =>
      route.fulfill({
        json: {
          kind: "guest",
          userId: "09c2a7e3-aa70-49fd-bec1-74ab970850b9",
        } satisfies PostApiV1AuthSessionResponse,
      }),
    );
    await page.route("**/participant/comparisons/read", (route) =>
      route.fulfill({ json: ballot }),
    );
    await page.route("**/participant/comparisons/report", (route) =>
      route.fulfill({
        json: {
          kind: "restricted",
          reason: "facilitators_only",
        } satisfies PostApiV1ConversationParticipantComparisonsReportResponse,
      }),
    );
    const firstRead = page.waitForRequest("**/participant/comparisons/read");
    await page.goto("/activity/activity");
    expect((await firstRead).headers().authorization).toBeDefined();
    const cards = page.getByRole("group", {
      name:
        comparisonMethod === "bws"
          ? en.participant_comparison_bws_prompt
          : en.participant_comparison_pairwise_prompt,
      exact: true,
    });
    await expect(cards.getByText(statement, { exact: true })).toBeVisible();
    await expect(
      cards.locator('time, img, [aria-haspopup="menu"]'),
    ).toHaveCount(0);
    await expect(
      cards.getByRole("button", { name: en.abuse_actions }),
    ).toHaveCount(0);
    for (const text of [
      "riverside_team",
      en.gathering_analysis_anonymous,
      en.participant_statement_report,
    ])
      await expect(cards.getByText(text, { exact: true })).toHaveCount(0);
    const buttons = cards.getByRole("button", { name: en.common_view_details });
    await buttons.first().press("Enter");
    const reader = page.getByRole("dialog");
    await expect(reader.getByText(statement, { exact: true })).toBeVisible();
    await expect(
      reader.getByText("riverside_team", { exact: true }),
    ).toBeVisible();
    await expect(reader.locator("header img")).toBeVisible();
    const time = reader.locator("time");
    await expect(time).toBeVisible();
    await expect(time).toHaveAttribute("datetime", createdAt);
    await expect(time).toHaveText("2 hours ago");
    await expect(reader.getByText(en.participant_statement_report)).toHaveCount(
      0,
    );
    await reader.getByRole("button", { name: en.abuse_actions }).press("Enter");
    await expect(
      reader.getByRole("menuitem", { name: en.authoring_edit_statement }),
    ).toHaveCount(0);
    await reader
      .getByRole("menuitem", { name: en.participant_statement_report })
      .press("Enter");
    await expect(
      page.getByText(en.abuse_shared, { exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(
      reader.getByRole("button", { name: en.abuse_actions }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(buttons.first()).toBeFocused();
    await buttons.last().press("Enter");
    await expect(
      reader.getByText(en.gathering_analysis_anonymous, { exact: true }),
    ).toBeVisible();
    await expect(reader.locator("header img")).toHaveCount(0);
    await expect(reader.getByText("riverside_team")).toHaveCount(0);
  });
}

test("comparison search preserves ranks and deep reading positions across Analysis navigation", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "prioritizing";
  projectApi.allowSignedRead = true;
  await provisionSignedInDevice(page);
  await page.setViewportSize({ width: 390, height: 844 });
  let hasSurvey = true;
  const subject = {
    kind: "ranking_item",
    conversationSlugId: "activity",
    itemSlugId: "item40",
    sourceVersion: firstVersion,
  } as const;
  const original = "Café au bord de la rivière";
  const translated = "Café by the river";
  let originalOnly = false;
  await page.route("**/content-translation/request", (route) => {
    expect(route.request().postDataJSON()).toEqual({
      subject,
      targetLanguageCode: "en",
      requestMode: "read_existing",
    });
    return route.fulfill({
      json: {
        success: true,
        subject,
        content: {
          kind: "translatable",
          sourceVersion: firstVersion,
          initialMode: "original",
          translation: {
            status: "completed",
            sourceLanguage: {
              kind: "recognized",
              languageCode: "fr",
              label: "French",
            },
            targetLanguageCode: "en",
          },
          variants: {
            original: { content: original },
            translated: { content: translated },
          },
        },
      } satisfies PostApiV1ContentTranslationRequestResponse,
    });
  });
  await page.route("**/participant/comparisons/report", (route) =>
    route.fulfill({
      json: {
        kind: "report",
        method: "pairwise",
        hasSurvey,
        isClosed: false,
        checkpoints: [],
        frame: {
          counts: {
            participantCount: 5,
            totalParticipantCount: 5,
            itemCount: 41,
            comparisonCount: 50,
            totalComparisonCount: 50,
          },
          ranking: Array.from({ length: 41 }, (_, index) => ({
            itemSlugId: `item${String(index)}`,
            avgRank: originalOnly ? 41 - index : index + 1,
            score: (60 - index) / 100,
            participantCount: 5,
            lifecycleStatus: "active" as const,
            isDeleted: false as const,
            displayContent: {
              status: "available" as const,
              sourceVersion: firstVersion,
              mode: originalOnly
                ? ("original" as const)
                : ("translated" as const),
              content: {
                content:
                  index === 40
                    ? `<p>${originalOnly ? original : translated}</p>`
                    : `Route ${String(index)}`,
              },
              translationControl:
                index === 40 &&
                !originalOnly &&
                route.request().headers().authorization
                  ? {
                      status: "completed" as const,
                      alternateMode: "original" as const,
                      canRequestAlternate: true,
                    }
                  : null,
            },
            externalUrl: null,
          })),
        },
      } satisfies PostApiV1ConversationParticipantComparisonsReportResponse,
    }),
  );
  await page.route("**/participant/survey/report", (route) =>
    route.fulfill({
      json: {
        kind: "report",
        basis: "current",
        hasSurvey: true,
        suppressionThreshold: 5,
        rows: [],
      } satisfies PostApiV1ConversationParticipantSurveyReportResponse,
    }),
  );
  await page.goto("/activity/activity");
  const main = page.getByRole("main");
  await expect.poll(() => getActivityStreams(projectApi)).toHaveLength(1);
  await main.getByRole("link", { name: en.draft_preview_analysis }).click();
  const ranking = page.getByRole("region", {
    name: en.comparison_analysis_community,
    exact: true,
  });
  const rows = ranking.getByRole("listitem");
  await expect(rows).toHaveCount(3);
  await expect(
    page.getByRole("region", { name: en.polis_analysis_survey_results }),
  ).toContainText(en.polis_analysis_no_observations);
  await page
    .getByRole("button", {
      name: en.comparison_analysis_community,
      exact: true,
    })
    .click();
  await expect(rows).toHaveCount(20);
  const search = ranking.getByRole("searchbox");
  await search.fill("river cafe");
  await expect(rows).toHaveCount(1);
  await expect(rows).toHaveAttribute("value", "41");
  await expect(rows).toContainText(translated);
  await search.fill("café");
  await rows
    .getByRole("button", { name: en.participant_translation_show_original })
    .click();
  await expect(rows).toContainText(original);
  const actions = rows.getByRole("button", { name: en.abuse_actions });
  await actions.click();
  await page
    .getByRole("menuitem", { name: en.participant_statement_report })
    .click();
  const dialog = page.getByRole("dialog", {
    name: en.participant_statement_report,
  });
  await expect(dialog.getByText(en.abuse_shared)).toBeVisible();
  await dialog.getByRole("combobox", { name: en.abuse_reason }).click();
  await expect(
    page.getByRole("option", { name: en.abuse_facilitator }),
  ).toHaveCount(0);
  await page.getByRole("option", { name: en.abuse_spam }).click();
  const submit = "**/abuse-report/submit";
  await page.route(submit, (route) => route.fulfill({ status: 409 }));
  const submitted = page.waitForRequest(submit);
  await dialog.getByRole("button", { name: en.abuse_send }).click();
  expect((await submitted).postDataJSON()).toMatchObject({
    target: {
      kind: "prioritizationItem",
      itemSlugId: "item40",
      conversationSlugId: "activity",
      sourceVersion: firstVersion,
    },
    displayedText: original,
  });
  await expect(dialog.getByRole("alert")).toHaveText(en.abuse_changed);
  await page.keyboard.press("Escape");
  await expect(actions).toBeFocused();
  await search.fill("riviere");
  await expect(rows).toHaveAttribute("value", "41");
  await search.fill("Route");
  await search.fill("riviere");
  await expect(rows).toContainText(original);
  await search.fill("café");
  await rows
    .getByRole("button", { name: en.participant_translation_show_translation })
    .click();
  await expect(rows).toContainText(translated);
  await ranking
    .getByRole("button", { name: en.org_public_clear_search })
    .click();
  await expect(search).toBeFocused();
  await expect(rows).toHaveCount(20);
  await rows.last().scrollIntoViewIfNeeded();
  await expect(rows).toHaveCount(40);
  await rows.nth(35).scrollIntoViewIfNeeded();
  const top = await main.evaluate((pane) => pane.scrollTop);
  const survey = main.getByRole("button", {
    name: en.polis_analysis_survey,
    exact: true,
  });
  const community = main.getByRole("button", {
    name: en.comparison_analysis_community,
    exact: true,
  });
  await survey.evaluate((button) => {
    button.focus({ preventScroll: true });
  });
  await page.keyboard.press("Enter");
  await expect(survey).toHaveAttribute("aria-current", "page");
  await community.click();
  await expect(rows.nth(35)).toBeInViewport();
  await expect(main).toHaveJSProperty("scrollTop", top);
  await page.goBack();
  await expect(page).toHaveURL("/activity/activity");
  await expect(community).toHaveCount(0);
  await page.goForward();
  await expect(rows.nth(35)).toBeInViewport();
  await expect(main).toHaveJSProperty("scrollTop", top);

  await expect.poll(() => getActivityStreams(projectApi)).toHaveLength(1);
  hasSurvey = false;
  for (const stream of getActivityStreams(projectApi))
    stream.write(
      `event: conversation_survey_updated\ndata: ${JSON.stringify({
        conversationSlugId: "activity",
        configChanged: true,
        timestamp: Date.now(),
      })}\n\n`,
    );
  await expect(survey).toHaveCount(0);
  await expect(main).toHaveJSProperty("scrollTop", top);
  await search.fill("cafe");
  await main
    .getByRole("button", { name: en.polis_controls_pause, exact: true })
    .click();
  originalOnly = true;
  await main
    .getByRole("button", { name: en.refresh, exact: true })
    .press("Enter");
  await expect(rows).toContainText(original);
  await expect(rows).toHaveAttribute("value", "41");
  await main
    .getByRole("button", { name: en.polis_controls_live_label, exact: true })
    .click();
  await expect(rows).toHaveAttribute("value", "1");
});

test("a comparison checkpoint recovers with Retry and stays selected through a failed refresh and reconnect", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "prioritizing";
  const checkpointSlugId = "aBc12_-3";
  const path = `/activity/activity?tab=analysis&checkpoint=${checkpointSlugId}`;
  let unavailable: "current" | "checkpoint" | undefined = "current";
  await page.route(
    "**/conversation/participant/comparisons/report",
    (route) => {
      const historical = route.request().postData()?.includes(checkpointSlugId);
      if (unavailable === (historical ? "checkpoint" : "current"))
        return route.fulfill({ status: 503 });
      const participants = historical ? 2 : 5;
      return route.fulfill({
        json: {
          kind: "report",
          method: "pairwise",
          isClosed: false,
          checkpoints: [
            {
              checkpointSlugId,
              createdAt: "2026-01-08T12:00:00Z",
              reasons: [],
            },
          ],
          frame: {
            checkpointSlugId: historical ? checkpointSlugId : undefined,
            ranking: historical
              ? [
                  {
                    itemSlugId: "removed",
                    avgRank: 1,
                    score: 0.75,
                    participantCount: participants,
                    lifecycleStatus: "active",
                    isDeleted: true,
                    displayContent: null,
                    externalUrl: null,
                  },
                  {
                    itemSlugId: "hidden",
                    avgRank: 2,
                    score: 0.25,
                    participantCount: participants,
                    lifecycleStatus: "active",
                    isDeleted: true,
                    redactionReason: "hidden_by_moderation",
                    displayContent: null,
                    externalUrl: null,
                  },
                ]
              : [],
            counts: {
              participantCount: participants,
              totalParticipantCount: participants,
              itemCount: historical ? 2 : 0,
              comparisonCount: 0,
              totalComparisonCount: 0,
            },
          },
        } satisfies PostApiV1ConversationParticipantComparisonsReportResponse,
      });
    },
  );
  await page.goto(path);
  const retry = page.getByRole("main").getByRole("button", {
    name: en.auth_retry,
    exact: true,
  });
  await expect(retry).toBeEnabled();
  unavailable = undefined;
  await retry.press("Enter");
  const count = page.getByRole("button", { name: "Participants: 2" });
  await expect(count).toBeVisible();
  const deleted = page
    .getByRole("listitem")
    .filter({ hasText: en.statement_deleted });
  await expect(deleted).toContainText("75 / 100");
  await expect(deleted.getByText(en.statement_deleted_account)).toHaveCount(0);
  const moderated = page
    .getByRole("listitem")
    .filter({ hasText: en.statement_moderated });
  await expect(moderated).toHaveAttribute("value", "2");
  await expect(moderated).toContainText("25 / 100");
  await expect(moderated.locator("a, button")).toHaveCount(0);
  await expect(
    page.getByText(en.polis_controls_start, { exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(path);

  await page
    .getByRole("main")
    .getByRole("link", { name: en.app_nav_participate, exact: true })
    .click();
  await expect(page).toHaveURL("/activity/activity");
  unavailable = "checkpoint";
  await page
    .getByRole("main")
    .getByRole("link", { name: en.draft_preview_analysis, exact: true })
    .click();
  await expect(page).toHaveURL(path);
  await expect(retry).toBeEnabled();
  await expect(count).toBeVisible();
  unavailable = undefined;
  for (const stream of projectApi.streams.keys()) stream.end();
  await expect(retry).toHaveCount(0);
  await expect(count).toBeVisible();
  await expect(page).toHaveURL(path);
});

for (const action of ["automatic", "generate"] as const) {
  test(`Mapping description requests respect the ${action} action`, async ({
    page,
    projectApi,
  }) => {
    projectApi.conversationType = "polis";
    projectApi.mappingReportParticipants = 12;
    projectApi.mappingDescriptionAction = action;
    const requests: unknown[] = [];
    const response = Promise.withResolvers<undefined>();
    await page.route(
      "**/participant/mapping/descriptions/request",
      async (route) => {
        requests.push(route.request().postDataJSON());
        await response.promise;
        await route.fulfill({ json: { status: "requested" } });
      },
    );
    const selection = action === "generate" ? "&groupCount=2" : "";
    await page.goto(`/activity/activity?tab=analysis&view=groups${selection}`);
    const generate = page.getByRole("button", {
      name: en.mapping_report_generate_group_descriptions,
    });
    try {
      if (action === "generate") {
        await expect(generate).toBeVisible();
        expect(requests).toEqual([]);
        await generate.press("Enter");
        await expect(generate).toHaveAttribute("aria-busy", "true");
        await expect(generate).toBeFocused();
        await page.keyboard.press("Enter");
      }
      await expect.poll(() => requests.length).toBe(1);
      expect(requests[0]).toMatchObject({
        conversationSlugId: "activity",
        audience: "participant",
        descriptionCursor: action === "generate" ? "frame-12-two" : "frame-12",
        ...(action === "generate" ? { analysisView: "2" } : {}),
      });
    } finally {
      response.resolve(undefined);
    }
    await expect(generate).toBeHidden();
    if (action === "generate") {
      await expect(
        page.getByRole("status").filter({
          hasText: en.mapping_report_preparing_group_descriptions,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: en.polis_analysis_opinion_groups }),
      ).toBeFocused();
    }
    expect(requests).toHaveLength(1);
  });
}

test("Mapping continues explicit generation on new live frames but only checks an uncertain request", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 12;
  projectApi.mappingDescriptionAction = "generate";
  projectApi.mappingLabels = {
    "0": { key: "0", aiLabel: "Walkers", aiSummary: "Partial description" },
  };
  const cursors: string[] = [];
  await page.route(
    "**/participant/mapping/descriptions/request",
    async (route) => {
      const { descriptionCursor } = z
        .object({ descriptionCursor: z.string() })
        .parse(route.request().postDataJSON());
      cursors.push(descriptionCursor);
      if (descriptionCursor === "frame-12")
        await route.fulfill({ json: { status: "requested" } });
      else await route.abort("connectionreset");
    },
  );
  await page.goto("/activity/activity?tab=analysis&view=groups");
  await expect.poll(() => projectApi.streams.size).toBe(1);
  await expect(page.getByText("Walkers").first()).toBeVisible();
  const generate = page.getByRole("button", {
    name: en.mapping_report_generate_group_descriptions,
  });
  await generate.click();
  await expect(generate).toBeHidden();
  projectApi.mappingReportParticipants = 13;
  const event = {
    conversationSlugId: "activity",
    conversationViewSnapshotId: 2,
    analysisSnapshotId: 2,
    checkpointChanged: false,
    displayableGroupCounts: [2],
    timestamp: Date.now(),
    changeKind: "snapshot",
  };
  for (const stream of projectApi.streams.keys())
    stream.write(
      `event: conversation_analysis_updated\ndata: ${JSON.stringify(event)}\n\n`,
    );
  const retry = page.getByRole("button", { name: en.auth_retry, exact: true });
  await expect(retry).toBeEnabled();
  projectApi.mappingDescriptionAction = undefined;
  projectApi.mappingLabels = {
    "1": { key: "1", aiLabel: "Cyclists", aiSummary: "Updated description" },
  };
  await retry.click();
  await expect(page.getByText("Cyclists").first()).toBeVisible();
  expect(cursors).toEqual(["frame-12", "frame-13"]);
});

test("Mapping checks a lost generation reply without resubmitting", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 12;
  projectApi.mappingDescriptionAction = "generate";
  let submissions = 0;
  await page.route(
    "**/participant/mapping/descriptions/request",
    async (route) => {
      submissions++;
      projectApi.mappingDescriptionAction = undefined;
      projectApi.mappingLabels = {
        "0": { key: "0", aiLabel: "Walkers", aiSummary: "New description" },
      };
      await route.abort("connectionreset");
    },
  );
  await page.goto("/activity/activity?tab=analysis&view=groups&groupCount=2");
  const generate = page.getByRole("button", {
    name: en.mapping_report_generate_group_descriptions,
  });
  await generate.click();
  await expect(page.getByText("Walkers").first()).toBeVisible();
  await expect(generate).toBeHidden();
  expect(submissions).toBe(1);
});

test("Mapping keeps a pending generation scoped to its variant", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 12;
  projectApi.mappingDescriptionAction = "generate";
  projectApi.mappingOptions = [
    { view: "facilitator_preference", status: "available", groupCount: 3 },
    { view: "auto", status: "recommended", groupCount: 3 },
    {
      view: "2",
      status: "available",
      scores: { overall: 64, clarity: 58, balance: 75 },
    },
  ];
  const release = Promise.withResolvers<undefined>();
  let writes = 0;
  await page.route(
    "**/participant/mapping/descriptions/request",
    async (route) => {
      writes++;
      await release.promise;
      await route.fulfill({ json: { status: "requested" } });
    },
  );
  const path = "/activity/activity?tab=analysis&view=groups&groupCount=2";
  projectApi.mappingMainLabels = {
    "0": { key: "0", aiLabel: "Walkers", aiSummary: "Main description" },
  };
  await page.goto(path);
  const generate = page.getByRole("button", {
    name: en.mapping_report_generate_group_descriptions,
  });
  try {
    await generate.click();
    await expect.poll(() => writes).toBe(1);
    await page.getByRole("button", { name: /^Group count:/ }).click();
    await page
      .getByRole("dialog", { name: en.polis_controls_group_count })
      .getByRole("button", { name: en.polis_controls_facilitator })
      .click();
    await expect(page.getByText("Walkers").first()).toBeVisible();
  } finally {
    release.resolve(undefined);
  }
  projectApi.mappingDescriptionAction = "pending";
  await page.getByRole("button", { name: /^Group count:/ }).click();
  await page
    .getByRole("dialog", { name: en.polis_controls_group_count })
    .getByRole("button", { name: /^2 groups/ })
    .click();
  await expect(page).toHaveURL(/groupCount=2/);
  await expect(page.getByText("Walkers")).toHaveCount(0);
  await expect(generate).toBeHidden();
  expect(writes).toBe(1);
});

test("Mapping waits longer only for English labels with an active translation", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 12;
  projectApi.mappingDescriptionAction = "pending";
  const waiting = {
    key: "0",
    aiLabel: "Walkers",
    aiSummary: "English description",
    isEnglishFallback: true,
  } satisfies NonNullable<
    PostApiV1ConversationParticipantMappingReportLabelsResponse["labels"]["0"]
  >;
  projectApi.mappingLabels = { "0": waiting };
  const refreshed = {
    "0": { ...waiting, translationState: "processing" },
    "1": {
      key: "1",
      aiLabel: "Cyclists",
      aiSummary: "Fallback after failure",
      isEnglishFallback: true,
      translationState: "failed",
    },
  };
  await page.route(`**${mappingReportPath}/labels`, (route) =>
    route.fulfill({
      json: {
        labels: refreshed,
        groupDescriptionDisplay: { displayedLocale: "en" },
      },
    }),
  );
  await page.clock.install();
  const checked = page.waitForResponse(`**${mappingReportPath}/labels`);
  await page.goto("/activity/activity?tab=analysis&view=groups");
  await checked;
  await expect(page.getByText("Cyclists").first()).toBeVisible();
  await page.clock.fastForward(2800);
  await expect(page.getByText("Walkers").first()).toBeHidden();
  await page.clock.fastForward(1500);
  await expect(page.getByText("Walkers").first()).toBeVisible();
});

test("Mapping keeps English descriptions when verification is unavailable", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 12;
  projectApi.mappingDescriptionAction = "automatic";
  projectApi.mappingLabels = {
    "0": {
      key: "0",
      aiLabel: "English fallback",
      aiSummary: "Published description",
      isEnglishFallback: true,
    },
  };
  let attempts = 0;
  await page.route(
    "**/participant/mapping/descriptions/request",
    async (route) => {
      attempts++;
      await route.fulfill({ status: 428, json: {} });
    },
  );
  await page.goto("/activity/activity?tab=analysis&view=groups");
  await expect.poll(() => attempts).toBe(1);
  await expect(page.getByText("English fallback").first()).toBeVisible();
  await page.getByRole("button", { name: en.auth_retry, exact: true }).click();
  await expect.poll(() => attempts).toBe(2);
  await expect(
    page.getByRole("button", {
      name: en.mapping_report_generate_group_descriptions,
    }),
  ).toHaveCount(0);
});

test("Mapping compares scored group counts before changing the view", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 12;
  projectApi.mappingOptions = [
    { view: "facilitator_preference", status: "available", groupCount: 2 },
    { view: "auto", status: "recommended", groupCount: 3 },
    {
      view: "2",
      status: "available",
      scores: { overall: 64, clarity: 58, balance: 75 },
    },
    {
      view: "3",
      status: "recommended",
      scores: { overall: 87, clarity: 80, balance: 100 },
    },
    { view: "4", status: "unavailable" },
    {
      view: "5",
      status: "discouraged",
      scores: { overall: 35, clarity: null, balance: 100 },
    },
  ];
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/activity/activity?tab=analysis&view=groups");
  const trigger = page.getByRole("button", { name: /^Group count:/ });
  await page
    .getByRole("button", { name: en.polis_controls_pause, exact: true })
    .click();
  await trigger.click();
  const dialog = page.getByRole("dialog", {
    name: en.polis_controls_group_count,
  });
  await dialog
    .getByRole("button", { name: en.polis_controls_facilitator })
    .click();
  await expect(
    page.getByRole("button", { name: en.polis_controls_live_label }),
  ).toBeVisible();
  await trigger.click();
  await expect(
    dialog.getByRole("button", { name: en.polis_controls_auto_highest }),
  ).toContainText("3 groups");
  await expect(
    dialog.getByRole("button", { name: "3 groups 87/100", exact: true }),
  ).toBeEnabled();
  await expect(dialog.getByRole("button", { name: /4 groups/ })).toBeDisabled();
  const five = dialog.getByRole("button", { name: /5 groups/ });
  await expect(five).toBeEnabled();
  await expect(five).toContainText(en.polis_controls_discouraged);
  const details = dialog.getByRole("button", {
    name: en.polis_controls_score_details,
  });
  await details.press("Enter");
  await expect(details).toBeFocused();
  await expect(dialog.getByRole("row", { name: "5 35 — 100" })).toBeInViewport({
    ratio: 1,
  });
  await expect(
    dialog.getByText(en.polis_controls_discouraged_help),
  ).toBeVisible();
  await dialog.getByRole("button", { name: /^2 groups/ }).press("Enter");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(trigger).toContainText(en.polis_controls_fixed);
  await expect(page).toHaveURL(/groupCount=2/);
});

test("Mapping recovers from an unavailable fixed count without losing picker focus", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 12;
  projectApi.mappingOptions = [
    { view: "facilitator_preference", status: "available", groupCount: null },
    { view: "auto", status: "recommended", groupCount: 2 },
    {
      view: "2",
      status: "recommended",
      scores: { overall: 87, clarity: 80, balance: 100 },
    },
    {
      view: "3",
      status: "available",
      scores: { overall: 64, clarity: 58, balance: 75 },
    },
    { view: "4", status: "unavailable" },
  ];
  await page.goto("/activity/activity?tab=analysis&view=groups&groupCount=4");
  const warning = page.getByText(en.mapping_report_group_count_unavailable);
  await expect(warning).toBeVisible();
  const trigger = page.getByRole("button", { name: /^Group count:/ });
  await expect(trigger).toContainText(en.polis_controls_unavailable);
  await trigger.click();
  const dialog = page.getByRole("dialog");
  const preference = dialog.getByRole("button", {
    name: en.polis_controls_facilitator,
  });
  await expect(preference).toContainText(en.polis_controls_auto);
  await preference.click();
  await expect(warning).toHaveCount(0);
  await expect(trigger).toContainText("2 groups");
  await expect.poll(() => projectApi.streams.size).toBe(1);
  await trigger.press("Enter");
  const three = dialog.getByRole("button", { name: /^3 groups/ });
  await three.focus();
  projectApi.mappingOptions = projectApi.mappingOptions.map((option) =>
    option.view === "3" ? { view: "3", status: "unavailable" } : option,
  );
  publishTwoGroupSnapshot(projectApi);
  await expect(three).toBeDisabled();
  await expect(dialog.locator("button:enabled:focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
});

test("Mapping preserves votes for hidden checkpoint statements and statements deleted after close", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.conversationClosed = true;
  const checkpointSlugId = "checkpt1";
  const counters = {
    opinionCount: 1,
    totalOpinionCount: 1,
    voteCount: 2,
    totalVoteCount: 2,
    participantCount: 2,
    totalParticipantCount: 2,
    moderatedOpinionCount: 0,
    hiddenOpinionCount: 0,
    isClosed: false,
  };
  let closingResultStatus: "pending" | "ready" = "pending";
  await page.route(`**${mappingReportPath}`, (route) => {
    const historical = route.request().postData()?.includes(checkpointSlugId);
    return route.fulfill({
      json: {
        kind: "report",
        isClosed: true,
        closingResultStatus: historical ? undefined : closingResultStatus,
        hasSurvey: false,
        checkpoints: [
          {
            ...counters,
            checkpointSlugId,
            createdAt: "2026-01-08T12:00:00Z",
            activatedAt: "2026-01-08T12:00:00Z",
            reasons: [],
          },
        ],
        analysisView: {
          requestedView: "facilitator_preference",
          canonicalView: "facilitator_preference",
          resolvedGroupCount: null,
          options: [],
        },
        counters: { ...counters, isClosed: !historical },
        opinions: [
          {
            opinionSlugId: historical ? "hidden" : "deleted",
            isSeed: false,
            votes: { numAgrees: 2, numDisagrees: 0, numPasses: 0 },
            content: {
              status: "redacted",
              reason: historical ? "hidden_by_moderation" : "statement_deleted",
            },
          },
        ],
      } satisfies PostApiV1ConversationParticipantMappingReportResponse,
    });
  });
  await page.goto(
    `/activity/activity?tab=analysis&view=statements&checkpoint=${checkpointSlugId}`,
  );
  const hidden = page.getByRole("button", { name: en.statement_moderated });
  await expect(hidden).toContainText(`${en.authoring_agree}: 2 (100%)`);
  const pending = page.getByText(en.closing_result_pending);
  await expect(pending).toHaveCount(0);
  await hidden.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(en.statement_moderated)).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: en.abuse_actions }),
  ).toHaveCount(0);
  await expect(dialog.getByText(en.statement_deleted_account)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: en.polis_controls_next }).click();
  await expect(
    page.getByRole("button", { name: en.statement_deleted }),
  ).toContainText(`${en.authoring_agree}: 2 (100%)`);
  await expect(pending).toBeVisible();
  closingResultStatus = "ready";
  await expect(pending).toHaveCount(0);
});

test("Mapping shows overall votes and unvoted statements before groups form", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.holdStreamReady = true;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(`**${mappingReportPath}`, (route) =>
    route.fulfill({
      json: {
        kind: "report",
        isClosed: false,
        hasSurvey: false,
        checkpoints: [],
        analysisView: {
          requestedView: "facilitator_preference",
          canonicalView: "facilitator_preference",
          resolvedGroupCount: null,
          options: [],
        },
        counters: {
          opinionCount: 6,
          totalOpinionCount: 6,
          voteCount: 15,
          totalVoteCount: 15,
          participantCount: 5,
          totalParticipantCount: 5,
          moderatedOpinionCount: 0,
          hiddenOpinionCount: 0,
          isClosed: false,
        },
        opinions: Array.from({ length: 6 }, (_, index) => {
          const text = `Trail option ${String(index)}`;
          return {
            opinionSlugId: `option${String(index)}`,
            isSeed: true,
            votes: { numAgrees: index, numDisagrees: 0, numPasses: 0 },
            content: {
              status: "visible" as const,
              html: text,
              sourceLanguageCode: "en",
              moderation: { status: "unmoderated" as const },
              displayContent: {
                status: "available" as const,
                sourceVersion: firstVersion,
                mode: "original" as const,
                content: { content: text },
                translationControl: null,
              },
            },
          };
        }),
      } satisfies PostApiV1ConversationParticipantMappingReportResponse,
    }),
  );
  await page.goto("/activity/activity?tab=analysis");
  await expect(page.getByText(en.mapping_report_groups_pending)).toBeVisible();
  await expect(
    page.getByRole("link", { name: en.mapping_report_vote_more }),
  ).toBeVisible();
  await expect(
    page.getByText(`${en.authoring_agree}: 5 (100%)`, { exact: true }),
  ).toBeVisible();
  for (const name of [
    en.polis_analysis_groups,
    en.polis_analysis_survey,
    en.polis_analysis_approved,
  ]) {
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(
      0,
    );
  }
  await expect(page.getByText(/^Trail option \d$/)).toHaveText([
    "Trail option 5",
    "Trail option 4",
    "Trail option 3",
    "Trail option 2",
    "Trail option 1",
  ]);
  await page
    .getByRole("button", {
      name: en.prioritization_analysis_statements,
      exact: true,
    })
    .click();
  await expect(page.getByText("Trail option 0", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/view=statements/);
  await page.getByRole("button", { name: en.collection_filters }).click();
  await page.getByRole("radio", { name: en.mapping_list_unvoted }).click();
  await expect(page.getByText(/^Trail option \d$/)).toHaveText([
    "Trail option 0",
  ]);
  await page
    .getByRole("button", { name: en.selector_clear, exact: true })
    .click();
  await page.keyboard.press("Escape");
  await expect(page.getByText(/^Trail option \d$/)).toHaveCount(6);

  // A full analysis can arrive while someone is browsing the statements.
  projectApi.mappingReportParticipants = 5;
  projectApi.mappingStatement = "Trail option 5";
  await page.unroute(`**${mappingReportPath}`);
  await expect.poll(() => projectApi.streams.size).toBe(1);
  for (const stream of projectApi.streams.keys())
    stream.write(
      `event: conversation_analysis_updated\ndata: ${JSON.stringify({
        conversationSlugId: "activity",
        conversationViewSnapshotId: 2,
        analysisSnapshotId: 2,
        displayableGroupCounts: [2],
        timestamp: Date.now(),
        changeKind: "snapshot",
        checkpointChanged: true,
      })}\n\n`,
    );
  const approved = page.getByRole("button", {
    name: en.polis_analysis_approved,
    exact: true,
  });
  await expect(approved).toBeVisible();
  await expect(page).toHaveURL(/view=statements/);
  await approved.click();
  await expect(page.getByText("Trail option 5", { exact: true })).toBeVisible();
  await expect(page.getByText("#1", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/view=approved/);
});

async function openSavedSurvey({
  page,
  projectApi,
  answerState = "saved",
}: {
  page: Page;
  projectApi: ProjectApi;
  answerState?: "saved" | "superseded" | "confirm_choice" | "confirm_skip";
}) {
  const superseded = answerState === "superseded";
  const needsConfirmation =
    answerState === "confirm_choice" || answerState === "confirm_skip";
  projectApi.allowSignedRead = true;
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 3;
  await provisionSignedInDevice(page);
  const questionSlugId = "9cf74e9d-8883-4b5d-8e51-1a01497ae101";
  const north = "f3490ea1-7b9d-42ad-9873-f5a672008591";
  const south = "93bad13d-9988-4219-a784-d75864a1dd3f";
  const saved = { text: "Near the station" };
  const currentRevision = {
    assignmentRevision: 3,
    projectRevision: 4,
    activityRevision: 0,
  };
  const sourceContent = {
    questionText: "Quartier",
    options: [
      { optionSlugId: north, optionText: "Nord" },
      { optionSlugId: south, optionText: "Sud" },
    ],
  };
  const displayContent = {
    sourceVersion: firstVersion,
    status: "available" as const,
    mode: "translated" as const,
    translationControl: null,
    content: {
      questionText: "District",
      options: [
        { optionSlugId: north, optionText: "North" },
        { optionSlugId: south, optionText: "South" },
      ],
    },
  };
  await page.route("**/participant/onboarding/survey/read", (route) =>
    route.fulfill({
      json: {
        success: true,
        canEdit: true,
        isClosed: false,
        currentRevision,
        reviewToken: "a".repeat(64),
        surveyGate: {
          hasSurvey: true,
          canParticipate: !needsConfirmation,
          status: needsConfirmation ? "needs_update" : "complete_valid",
        },
        questions: [
          {
            scope: "project",
            questionSlugId,
            questionText: sourceContent.questionText,
            displayOrder: 0,
            questionType: "choice",
            choiceDisplay: "list",
            constraints: { type: "choice", minSelections: 1, maxSelections: 1 },
            isRequired: answerState === "saved",
            isPublicAggregateSuppressionEnabled: false,
            isPassed: false,
            isMissingRequired: false,
            isStale: needsConfirmation,
            currentSemanticVersion: superseded ? 2 : 1,
            isCurrentAnswerValid: answerState === "saved",
            answeredQuestionSemanticVersion: 1,
            currentAnswer:
              superseded || answerState === "confirm_skip"
                ? undefined
                : {
                    questionType: "choice",
                    optionSlugIds: [north],
                    optionTextValues: { [north]: saved.text },
                  },
            options: sourceContent.options.map((o, displayOrder) => ({
              ...o,
              allowsText: o.optionSlugId === north,
              displayOrder,
            })),
            displayContent,
          },
        ],
      } satisfies PostApiV1ConversationParticipantOnboardingSurveyReadResponse,
    }),
  );
  await page.route("**/participant/survey/report", (route) =>
    route.fulfill({
      json: {
        kind: "report",
        hasSurvey: true,
        basis: "current",
        suppressionThreshold: 5,
        questionDisplayContents: [
          { questionSlugId, sourceContent, displayContent },
        ],
        rows: displayContent.content.options.map(
          ({ optionSlugId, optionText }) => ({
            scope: "overall",
            surveyScope: "project",
            clusterId: "",
            clusterLabel: "",
            questionId: questionSlugId,
            questionType: "choice",
            question: "District",
            optionId: optionSlugId,
            option: optionText,
            count: 1,
            respondentCount: 2,
            percentage: 50,
            isSuppressed: false,
            isPublicAggregateSuppressionEnabled: false,
          }),
        ),
      } satisfies PostApiV1ConversationParticipantSurveyReportResponse,
    }),
  );
  await page.goto("/activity/activity?tab=analysis");
  await expect(
    page.getByRole("button", { name: en.app_account_menu }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: en.polis_analysis_survey, exact: true })
    .click();
  const results = page.getByRole("region", {
    name: en.polis_analysis_survey_results,
  });
  await expect(results).toContainText("District");
  const review = page.getByRole("button", {
    name: en.participant_survey_review,
    exact: true,
  });
  const dialog = page.getByRole("dialog");
  const edit = dialog.getByRole("button", {
    name: en.participant_survey_manage_edit_answer,
  });
  return { results, review, dialog, edit, saved, north, currentRevision };
}

test("a superseded optional survey answer can be revisited or withdrawn without showing a skip", async ({
  page,
  projectApi,
}) => {
  const { review, dialog, saved } = await openSavedSurvey({
    page,
    projectApi,
    answerState: "superseded",
  });
  await review.click();
  await expect(dialog).not.toContainText(saved.text);
  await expect(dialog).not.toContainText(en.participant_survey_manage_skipped);
  await dialog
    .getByRole("button", {
      name: en.participant_survey_manage_withdraw_project,
    })
    .click();
  await expect(dialog).toContainText(
    en.participant_survey_withdraw_project_help,
  );
  await expect(dialog).toContainText(en.participant_survey_withdraw_exports);
  await dialog.getByRole("button", { name: en.project_create_cancel }).click();
  await dialog
    .getByRole("button", { name: en.participant_survey_manage_answer_question })
    .click();
  await expect(dialog.getByRole("radio", { name: "North" })).not.toBeChecked();
  await expect(dialog).not.toContainText(en.participant_survey_export_notice);
  await dialog
    .getByRole("button", { name: en.survey_response_privacy })
    .click();
  const privacy = page.getByRole("dialog", {
    name: en.survey_response_privacy,
  });
  await expect(privacy).toContainText(en.participant_survey_export_notice);
  await expect(
    privacy.getByRole("link", { name: en.settings_privacy_policy }),
  ).toHaveAttribute("href", "/legal/privacy");
  await page.keyboard.press("Escape");
  await expect(privacy).toBeHidden();
  await dialog.getByRole("radio", { name: "South" }).check();
  await expect(
    dialog.getByRole("button", {
      name: en.project_survey_outer_save,
      exact: true,
    }),
  ).toBeEnabled();
});

for (const skipped of [false, true]) {
  test(`reconfirming after withdrawal preserves the ${skipped ? "skip" : "choice and write-in"} through a lost save reply`, async ({
    page,
    projectApi,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    const { review, dialog, saved, north } = await openSavedSurvey({
      page,
      projectApi,
      answerState: skipped ? "confirm_skip" : "confirm_choice",
    });
    const writes: unknown[] = [];
    await page.route("**/participant/onboarding/survey/save", (route) => {
      writes.push(route.request().postDataJSON());
      return route.abort("connectionreset");
    });
    await review.click();
    await expect(dialog).toContainText(en.participant_survey_reconfirm);
    await expect(dialog).toContainText(
      skipped ? en.participant_survey_manage_skipped : saved.text,
    );
    await dialog
      .getByRole("button", { name: en.participant_survey_review, exact: true })
      .click();
    await expect(dialog.getByRole("radio", { name: "North" })).toBeChecked({
      checked: !skipped,
    });
    if (!skipped)
      await expect(dialog.getByRole("textbox")).toHaveValue(saved.text);
    expect(writes).toHaveLength(0);
    await dialog
      .getByRole("button", { name: en.project_survey_outer_save, exact: true })
      .click();
    await expect(
      dialog.getByRole("button", { name: en.org_check_again }),
    ).toBeEnabled();
    expect(writes).toMatchObject([
      {
        reviewToken: "a".repeat(64),
        answer: skipped
          ? null
          : {
              optionSlugIds: [north],
              optionTextValues: { [north]: saved.text },
            },
      },
    ]);
  });
}

test("Survey results and saved answers switch project wording locally without changing the selected option", async ({
  page,
  projectApi,
}) => {
  let requests = 0;
  await page.route("**/content-translation/request", (route) => {
    requests++;
    return route.abort();
  });
  const { results, review, dialog, edit, saved } = await openSavedSurvey({
    page,
    projectApi,
  });
  await results
    .getByRole("button", { name: en.participant_translation_show_original })
    .click();
  await expect(results).toContainText("Quartier");
  await expect(results).toContainText("Sud");
  await expect(results).not.toContainText(saved.text);
  await review.click();
  await expect(dialog).toContainText("North");
  await dialog
    .getByRole("button", { name: en.participant_translation_show_original })
    .click();
  await expect(dialog).toContainText("Nord");
  await expect(dialog).not.toContainText("Sud");
  await expect(dialog).toContainText(saved.text);
  await edit.click();
  const detail = dialog.getByRole("textbox");
  await expect(detail).toHaveValue(saved.text);
  await expect(
    dialog.getByText(en.participant_survey_project_questions),
  ).toHaveCount(0);
  await expect(
    dialog.getByText(en.participant_survey_welcome_title),
  ).toHaveCount(0);
  await expect(dialog.getByRole("progressbar")).toHaveCount(0);
  await dialog.getByRole("radio", { name: "South" }).check();
  await expect(detail).toHaveCount(0);
  await dialog
    .getByRole("button", { name: en.participant_translation_show_original })
    .click();
  await expect(dialog.getByRole("radio", { name: "Sud" })).toBeChecked();
  await dialog.getByRole("radio", { name: "Nord" }).check();
  await expect(detail).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(edit).toBeFocused();
  await expect(dialog).toContainText(saved.text);
  expect(requests).toBe(0);
});

test("a lost survey save checks the exact write-in and retries only reads", async ({
  page,
  projectApi,
}) => {
  const { results, review, dialog, edit, saved, north, currentRevision } =
    await openSavedSurvey({ page, projectApi });
  await review.click();
  await edit.click();
  const detail = dialog.getByRole("textbox");
  await expect(detail).toHaveValue(saved.text);
  await detail.fill("Near the park");
  const reply = Promise.withResolvers<undefined>();
  let saves = 0;
  await page.route("**/participant/onboarding/survey/save", async (route) => {
    saves++;
    expect(route.request().postDataJSON()).toMatchObject({
      knownSurveyRevision: currentRevision,
      answer: {
        optionSlugIds: [north],
        optionTextValues: { [north]: "Near the park" },
      },
    });
    await reply.promise;
    await route.abort("connectionreset");
  });
  const save = dialog.getByRole("button", {
    name: en.project_survey_outer_save,
    exact: true,
  });
  try {
    await save.click();
    await expect(detail).toBeDisabled();
    await expect(save).toBeDisabled();
  } finally {
    reply.resolve(undefined);
  }
  const check = dialog.getByRole("button", { name: en.org_check_again });
  await expect(check).toBeEnabled();
  // The first read returned the same choice with the old text. A failed
  // recheck must keep the intended edit available for another confirmation.
  let attempts = 0;
  await page.route("**/participant/onboarding/survey/read", (route) => {
    if (++attempts <= 2) return route.fulfill({ status: 503 });
    return route.fallback();
  });
  await check.press("Enter");
  await expect.poll(() => attempts).toBe(2);
  await expect(check).toBeEnabled();
  await expect(check).toBeFocused();
  saved.text = "Near the park";
  await check.press("Enter");
  await expect(edit).toBeFocused();
  await expect(dialog).toContainText(saved.text);
  await expect(results).not.toContainText(saved.text);
  expect(saves).toBe(1);
});

test("a rejected survey edit keeps the draft until an explicit resubmission", async ({
  page,
  projectApi,
}) => {
  const { review, edit, dialog } = await openSavedSurvey({ page, projectApi });
  await review.click();
  await edit.click();
  const detail = dialog.getByRole("textbox");
  await detail.fill("Near the market");
  let saves = 0;
  await page.route("**/participant/onboarding/survey/save", (route) => {
    saves++;
    return route.fulfill({ status: saves === 1 ? 429 : 409 });
  });
  const save = dialog.getByRole("button", {
    name: en.project_survey_outer_save,
    exact: true,
  });
  await save.click();
  const error = dialog.getByText(en.participant_survey_save_error);
  await expect(error).toBeVisible();
  await expect(detail).toHaveValue("Near the market");
  await detail.fill("Near the playground");
  await expect(error).toHaveCount(0);
  expect(saves).toBe(1);
  await save.click();
  await expect(dialog.getByText(en.participant_survey_changed)).toBeVisible();
  await expect(save).toBeEnabled();
  await expect(detail).toHaveValue("Near the playground");
  expect(saves).toBe(2);
});

test("a failed refresh after saving a survey offers a read-only retry inside My answers", async ({
  page,
  projectApi,
}) => {
  const { review, edit, dialog, saved } = await openSavedSurvey({
    page,
    projectApi,
  });
  await review.click();
  await edit.click();
  const detail = dialog.getByRole("textbox");
  await expect(detail).toHaveValue(saved.text);
  await detail.fill("Near the library");
  let saves = 0;
  let reads = 0;
  await page.route("**/participant/onboarding/survey/read", (route) => {
    if (saves && ++reads <= 2) return route.fulfill({ status: 503 });
    return route.fallback();
  });
  await page.route("**/participant/onboarding/survey/save", (route) => {
    saves++;
    saved.text = "Near the library";
    return route.fulfill({
      json: { saved: true, participationStatus: { status: "ready" } },
    });
  });
  await dialog
    .getByRole("button", { name: en.project_survey_outer_save, exact: true })
    .click();
  const retry = dialog.getByRole("button", { name: en.auth_retry });
  await expect(retry).toBeEnabled();
  await expect(edit).not.toBeVisible();
  await retry.press("Enter");
  await expect(dialog).toContainText(saved.text);
  await expect(edit).toBeEnabled();
  expect(saves).toBe(1);
});

test("Back during a survey save keeps a later edit independent of the first visit", async ({
  page,
  projectApi,
}) => {
  const { review, edit, dialog, saved } = await openSavedSurvey({
    page,
    projectApi,
  });
  const detail = dialog.getByRole("textbox");
  await review.click();
  await edit.click();
  await detail.fill("First edit");
  const release = Promise.withResolvers<undefined>();
  const save = "**/participant/onboarding/survey/save";
  const finished = Promise.withResolvers<undefined>();
  let saves = 0;
  await page.route(save, async (route) => {
    saves++;
    await release.promise;
    await route.fulfill({
      json: { saved: true, participationStatus: { status: "ready" } },
    });
    finished.resolve(undefined);
  });
  try {
    const sending = page.waitForRequest(save);
    await dialog
      .getByRole("button", { name: en.project_survey_outer_save, exact: true })
      .click();
    await sending;
    await page.goBack();
    await expect(edit).toBeFocused();
    await edit.click();
    await expect(detail).toHaveValue(saved.text);
    await detail.fill("New draft");
  } finally {
    release.resolve(undefined);
  }
  await finished.promise;
  await expect(detail).toHaveValue("New draft");
  await expect(detail).toBeEnabled();
  await page.goBack();
  await expect(edit).toBeFocused();
  expect(saves).toBe(1);
});

test("Mapping Survey follows the selected checkpoint and returns to current answers", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 3;
  await page.route("**/conversation/participant/survey/report", (route) => {
    const { mapping } = z
      .object({
        mapping: z
          .object({ checkpointSlugId: z.string().optional() })
          .optional(),
      })
      .parse(route.request().postDataJSON());
    const historical = mapping?.checkpointSlugId === "checkpt1";
    return route.fulfill({
      json: {
        kind: "report",
        hasSurvey: true,
        basis: "current",
        suppressionThreshold: 5,
        rows: [
          {
            scope: "overall",
            surveyScope: "activity",
            clusterId: "",
            clusterLabel: "",
            questionId: "area",
            questionType: "choice",
            question: historical ? "Previous wording" : "Current wording",
            optionId: "north",
            option: "North bank",
            count: 1,
            respondentCount: historical ? 2 : 3,
            percentage: historical ? 50 : 33.33,
            isSuppressed: false,
            isPublicAggregateSuppressionEnabled: false,
          },
        ],
      } satisfies PostApiV1ConversationParticipantSurveyReportResponse,
    });
  });
  await page.goto("/activity/activity?tab=analysis&checkpoint=checkpt1");
  await page
    .getByRole("button", { name: en.polis_analysis_survey, exact: true })
    .click();
  const results = page.getByRole("region", {
    name: en.polis_analysis_survey_results,
  });
  await expect(results).toContainText("Previous wording");
  await expect(results).toContainText("Answers: 2");
  await expect(results).toContainText("1 · 50%");
  await expect(
    results.getByText(en.participant_survey_activity_questions),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: en.polis_controls_next, exact: true })
    .click();
  await expect(results).toContainText("Current wording");
  await expect(results).toContainText("Answers: 3");
  await expect(results).not.toContainText("Previous wording");
});

for (const signal of ["visibility change", "reconnect"] as const) {
  test(`a ${signal} retires restricted Survey data even while another subtab is selected`, async ({
    page,
    projectApi,
  }) => {
    projectApi.conversationType = "polis";
    projectApi.mappingReportParticipants = 3;
    let unavailable = false;
    await page.route("**/conversation/participant/survey/report", (route) =>
      unavailable
        ? route.fulfill({ status: 503 })
        : route.fulfill({
            json: {
              kind: "report",
              hasSurvey: true,
              basis: "current",
              suppressionThreshold: 5,
              rows: [
                {
                  scope: "overall",
                  clusterId: "overall",
                  clusterLabel: "Everyone",
                  questionId: "area",
                  questionType: "choice",
                  question: "Which area?",
                  optionId: "north",
                  option: "North bank",
                  count: 15,
                  isSuppressed: false,
                  isPublicAggregateSuppressionEnabled: false,
                },
              ],
            } satisfies PostApiV1ConversationParticipantSurveyReportResponse,
          }),
    );
    await page.goto("/activity/activity?tab=analysis&view=survey");
    const answer = page.getByText("North bank", { exact: true });
    await expect(answer).toBeVisible();
    await page
      .getByRole("button", {
        name: en.prioritization_analysis_statements,
        exact: true,
      })
      .click();
    await expect(answer).toHaveCount(0);
    unavailable = true;
    await page.route(`**${mappingReportPath}`, (route) =>
      route.fulfill({
        json: {
          kind: "restricted",
          reason: "facilitators_only",
          hasSurvey: true,
        } satisfies PostApiV1ConversationParticipantMappingReportResponse,
      }),
    );
    for (const stream of projectApi.streams.keys()) {
      if (signal === "reconnect") {
        stream.end();
        continue;
      }
      stream.write(
        `event: conversation_results_visibility_updated\ndata: ${JSON.stringify(
          {
            conversationSlugId: "activity",
            timestamp: Date.now(),
          },
        )}\n\n`,
      );
    }
    await expect(
      page.getByText(en.mapping_report_facilitators_only),
    ).toBeVisible();
    await page
      .getByRole("button", { name: en.polis_analysis_survey, exact: true })
      .click();
    await expect(
      page.getByText(en.activity_survey_report_facilitators_only),
    ).toBeVisible();
    await expect(answer).toHaveCount(0);

    // A restriction hides the section immediately. Once it lifts, a failed
    // Survey refresh must not bring back answers from before the restriction.
    await page.unroute(`**${mappingReportPath}`);
    await page.evaluate(() =>
      window.dispatchEvent(new Event("visibilitychange")),
    );
    await expect(
      page.getByText(en.participant_conversation_load_error),
    ).toBeVisible();
    await expect(answer).toHaveCount(0);
  });
}

test("a Survey restriction retires a paused report when its own read fails", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 3;
  await page.goto("/activity/activity?tab=analysis");
  await page
    .getByRole("button", { name: en.polis_controls_pause, exact: true })
    .click();
  await page.route(`**${mappingReportPath}`, (route) =>
    route.fulfill({ status: 503 }),
  );
  await page.route("**/conversation/participant/survey/report", (route) =>
    route.fulfill({
      json: {
        kind: "restricted",
        reason: "facilitators_only",
      } satisfies PostApiV1ConversationParticipantSurveyReportResponse,
    }),
  );
  await page
    .getByRole("button", { name: en.polis_analysis_survey, exact: true })
    .click();
  await expect(
    page.getByText(en.activity_survey_report_facilitators_only),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: en.prioritization_analysis_statements,
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("button", { name: "Participants: 3" }),
  ).toHaveCount(0);
  const retry = page.getByRole("button", { name: en.auth_retry, exact: true });
  await expect(retry).toBeEnabled();
  projectApi.mappingReportParticipants = 5;
  await page.unroute(`**${mappingReportPath}`);
  await retry.click();
  await expect(
    page.getByRole("button", { name: "Participants: 5" }),
  ).toBeVisible();
});

async function mockMappingCounts({
  page,
  opinionCount,
  participantCount,
}: {
  page: Page;
  opinionCount: number;
  participantCount: number;
}) {
  await page.route("**/opinion/fetch-comment-stats-by-conversation", (route) =>
    route.fulfill({
      json: {
        conversationViewSnapshotId: 1,
        opinionCount,
        voteCount: 0,
        participantCount,
        totalOpinionCount: opinionCount,
        totalVoteCount: 0,
        totalParticipantCount: participantCount,
        moderatedOpinionCount: 0,
        hiddenOpinionCount: 0,
        isClosed: false,
      } satisfies PostApiV1OpinionFetchCommentStatsByConversationResponse,
    }),
  );
}

if (process.env.PROFILE_READS === "1") {
  for (const checkpoint of [false, true]) {
    const view = checkpoint ? "checkpoint" : "current";
    test(`profile reads: Mapping ${view}`, async ({ page, projectApi }) => {
      test.setTimeout(90_000);
      projectApi.conversationType = "polis";
      projectApi.mappingReportParticipants = 3;
      projectApi.singleCard = true;
      await mockMappingCounts({ page, opinionCount: 0, participantCount: 3 });
      await page.route("**/participant/survey/report", (route) =>
        route.fulfill({
          json: {
            kind: "report",
            basis: "current",
            hasSurvey: true,
            suppressionThreshold: 5,
            rows: [],
          } satisfies PostApiV1ConversationParticipantSurveyReportResponse,
        }),
      );
      const path = `/activity/activity?tab=analysis${checkpoint ? "&checkpoint=checkpt1" : ""}`;
      const participants = page.getByRole("button", {
        name: checkpoint ? "Participants: 2" : "Participants: 3",
      });
      await observeApi({
        page,
        phase: `${view}/open`,
        async run() {
          await openInteractivePage({ page, path });
          await expect(participants).toBeVisible();
          await expect.poll(() => projectApi.streams.size).toBe(1);
        },
      });
      // Sample real time so that fetch completions and SSE use the same clock.
      await observeApi({
        page,
        phase: `${view}/idle-32s`,
        run: () => wait(32_000),
      });
      await expect(participants).toBeVisible();
      await openLink({ page, href: `/project/${listedAddress}` });
      await expect.poll(() => projectApi.streams.size).toBe(0);
      const away = await observeApi({
        page,
        phase: `${view}/away-17s`,
        run: () => wait(17_000),
      });
      expect(away.has(mappingReportPath)).toBe(false);
    });
  }
}

function publishTwoGroupSnapshot(projectApi: ProjectApi) {
  const event = {
    changeKind: "snapshot",
    conversationSlugId: "activity",
    conversationViewSnapshotId: 2,
    analysisSnapshotId: 2,
    checkpointChanged: false,
    displayableGroupCounts: [2],
    timestamp: Date.now(),
  };
  for (const stream of projectApi.streams.keys()) {
    stream.write(
      `id: delivery:2\nevent: conversation_analysis_updated\ndata: ${JSON.stringify(event)}\n\n`,
    );
  }
}

test("Mapping Analysis keeps a paused frame while a live reader advances", async ({
  page,
  context,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 2;
  const livePage = await context.newPage();
  const path = "/activity/activity?tab=analysis";
  await Promise.all([page.goto(path), livePage.goto(path)]);
  const participants = (reader: Page, count: number) =>
    reader.getByRole("button", {
      name: `Participants: ${String(count)}`,
      exact: true,
    });
  await expect(participants(page, 2)).toBeVisible();
  await expect(participants(livePage, 2)).toBeVisible();
  await page
    .getByRole("button", { name: en.polis_controls_pause, exact: true })
    .click();
  const resume = page.getByRole("button", {
    name: en.polis_controls_live_label,
    exact: true,
  });
  await expect(resume).toBeFocused();
  await expect.poll(() => projectApi.streams.size).toBe(2);
  projectApi.mappingReportParticipants = 3;
  const pauseReaderRefresh = page.waitForResponse(
    (response) => response.url().endsWith(mappingReportPath) && response.ok(),
  );
  publishTwoGroupSnapshot(projectApi);
  await pauseReaderRefresh;
  await expect(participants(livePage, 3)).toBeVisible();
  await expect(participants(page, 2)).toBeVisible();
  await expect(resume).toBeFocused();
  const afterReconnect = page.waitForResponse(
    (response) => response.url().endsWith(mappingReportPath) && response.ok(),
  );
  for (const stream of projectApi.streams.keys()) stream.end();
  await afterReconnect;
  await expect(participants(page, 2)).toBeVisible();
  await expect(resume).toBeFocused();
  await resume.click();
  await expect(participants(page, 3)).toBeVisible();
  const pause = page.getByRole("button", {
    name: en.polis_controls_pause,
    exact: true,
  });
  await pause.click();
  await expect(resume).toBeVisible();
  projectApi.mappingReportParticipants = 4;
  projectApi.missedMappingRedaction = true;
  for (const stream of projectApi.streams.keys()) stream.end();
  await expect(participants(page, 4)).toBeVisible();
  await expect(pause).toBeVisible();
  await expect(page).toHaveURL(path);
  await expect(livePage).toHaveURL(path);
});

for (const { selection, count } of [
  { selection: "", count: 3 },
  { selection: "&groupCount=auto", count: 3 },
  { selection: "&checkpoint=checkpt1", count: 2 },
]) {
  test(`Mapping refreshes only labels until revalidation for tab=analysis${selection}`, async ({
    page,
    projectApi,
  }) => {
    projectApi.conversationType = "polis";
    projectApi.mappingReportParticipants = 3;
    projectApi.holdStreamReady = true;
    let reportReads = 0;
    const labelReads: unknown[] = [];
    page.on("request", (request) => {
      if (request.url().endsWith(mappingReportPath)) reportReads++;
      if (request.url().endsWith(`${mappingReportPath}/labels`))
        labelReads.push(request.postDataJSON());
    });
    await page.goto(`/activity/activity?tab=analysis${selection}`);
    await expect(
      page.getByRole("button", { name: `Participants: ${String(count)}` }),
    ).toBeVisible();
    await expect.poll(() => projectApi.streams.size).toBe(1);
    const initialReads = reportReads;
    const event = {
      conversationSlugId: "activity",
      conversationViewSnapshotId: 1,
      analysisSnapshotId: 1,
      displayableGroupCounts: [2],
      timestamp: Date.now(),
    };
    const summary = page.getByText("New description", { exact: true });
    projectApi.mappingLabels = {
      "0": { key: "0", aiLabel: "Walkers", aiSummary: "New description" },
    };
    for (const stream of projectApi.streams.keys())
      stream.write(
        `event: conversation_analysis_updated\ndata: ${JSON.stringify({
          ...event,
          changeKind: "descriptions",
          checkpointChanged: false,
          locales: ["en"],
          candidateIds: [1],
        })}\n\n`,
      );
    await expect(summary.filter({ visible: true })).toBeVisible();
    expect(reportReads).toBe(initialReads);
    expect(labelReads).toEqual([
      {
        conversationSlugId: "activity",
        descriptionCursor: `frame-${String(count)}`,
      },
    ]);

    // The full response can supersede an earlier label even for the same cursor.
    projectApi.mappingLabels = {
      "0": { key: "0", aiLabel: "Walkers", aiSummary: "Revised description" },
    };
    for (const stream of projectApi.streams.keys())
      stream.write(
        `event: conversation_analysis_updated\ndata: ${JSON.stringify({
          ...event,
          changeKind: "snapshot",
          checkpointChanged: true,
        })}\n\n`,
      );
    await expect(
      page
        .getByText("Revised description", { exact: true })
        .filter({ visible: true }),
    ).toBeVisible();
    await expect(summary).toHaveCount(0);
  });
}

test("late Mapping descriptions enrich the held result after Live advances", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 2;
  const path = "/activity/activity?tab=analysis";
  await page.goto(path);
  await page
    .getByRole("button", { name: en.polis_controls_pause, exact: true })
    .click();
  const resume = page.getByRole("button", {
    name: en.polis_controls_live_label,
  });
  await expect(resume).toBeFocused();
  await expect.poll(() => projectApi.streams.size).toBe(1);
  const event = {
    conversationSlugId: "activity",
    conversationViewSnapshotId: 2,
    analysisSnapshotId: 2,
    checkpointChanged: false,
    displayableGroupCounts: [2],
    timestamp: Date.now(),
  };
  projectApi.mappingReportParticipants = 3;
  const advanced = page.waitForResponse(
    async (response) =>
      response.url().endsWith(mappingReportPath) &&
      response.ok() &&
      (await response.text()).includes("frame-3"),
  );
  for (const stream of projectApi.streams.keys())
    stream.write(
      `event: conversation_analysis_updated\ndata: ${JSON.stringify({ ...event, changeKind: "snapshot" })}\n\n`,
    );
  await advanced;
  await page.route(`**${mappingReportPath}/labels`, async (route) => {
    const { descriptionCursor } = z
      .object({ descriptionCursor: z.string() })
      .parse(route.request().postDataJSON());
    await route.fulfill({
      json: {
        groupDescriptionDisplay: { displayedLocale: "en" },
        labels: {
          "0": {
            key: "0",
            aiLabel: "Walkers",
            aiSummary: `Summary for ${descriptionCursor}`,
          },
        },
      } satisfies PostApiV1ConversationParticipantMappingReportLabelsResponse,
    });
  });
  for (const stream of projectApi.streams.keys())
    stream.write(
      `event: conversation_analysis_updated\ndata: ${JSON.stringify({
        ...event,
        conversationViewSnapshotId: 1,
        analysisSnapshotId: 1,
        changeKind: "descriptions",
        locales: ["en"],
        candidateIds: [1],
      })}\n\n`,
    );
  await expect(
    page
      .getByText("Summary for frame-2", { exact: true })
      .filter({ visible: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Participants: 2" }),
  ).toBeVisible();
  await expect(resume).toBeFocused();
  await expect(page).toHaveURL(path);
  await resume.click();
  await expect(
    page.getByRole("button", { name: "Participants: 3" }),
  ).toBeVisible();
  await expect(page.getByText("Walkers", { exact: true })).toHaveCount(0);
});

test("Mapping drops a frozen frame after disconnection before the first replay cursor", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 2;
  projectApi.holdStreamReady = true;
  await page.goto("/activity/activity?tab=analysis");
  await expect.poll(() => projectApi.streams.size).toBe(1);
  const pause = page.getByRole("button", {
    name: en.polis_controls_pause,
    exact: true,
  });
  await pause.click();
  await expect(
    page.getByRole("button", {
      name: en.polis_controls_live_label,
      exact: true,
    }),
  ).toBeVisible();
  projectApi.mappingReportParticipants = 4;
  projectApi.holdStreamReady = false;
  for (const stream of projectApi.streams.keys()) stream.end();
  await expect(
    page.getByRole("button", { name: "Participants: 4" }),
  ).toBeVisible();
  await expect(pause).toBeVisible();
});

test("opening Analysis keeps the activity tabs in place through a slow first report", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 2;
  await page.setViewportSize({ width: 375, height: 667 });
  const report = Promise.withResolvers<undefined>();
  await page.route(`**${mappingReportPath}`, async (route) => {
    await report.promise;
    await route.continue();
  });
  await mockMappingCounts({ page, opinionCount: 0, participantCount: 1 });
  await page.route("**/opinion/fetch-page", (route) =>
    route.fulfill({ json: { items: [], nextCursor: null } }),
  );
  await openInteractivePage({ page, path: brandedActivity });
  const main = page.getByRole("main");
  const analysis = main.getByRole("link", {
    name: en.draft_preview_analysis,
    exact: true,
  });
  const participants = main.getByRole("button", { name: "Participants: 1" });
  await expect(participants).toBeInViewport();
  await expect(analysis).toBeInViewport();
  await page.evaluate(() => document.fonts.ready);
  const tabTop = () =>
    analysis.evaluate((link) => link.getBoundingClientRect().top);
  const top = await tabTop();
  try {
    const request = page.waitForRequest(`**${mappingReportPath}`);
    await analysis.click();
    await request;
    await expect(analysis).toHaveAttribute("aria-current", "page");
    await expect(participants).toBeInViewport();
    await expect(main.getByRole("heading", { level: 1 })).toBeInViewport();
    expect(await tabTop()).toBeCloseTo(top, 0);
  } finally {
    report.resolve(undefined);
  }
  await expect(
    main.getByRole("button", { name: "Participants: 2" }),
  ).toBeVisible();
  expect(await tabTop()).toBeCloseTo(top, 0);
});

test("opening Analysis deep in Statements reveals the first load and preserves both reading positions", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 2;
  const items = Array.from({ length: 20 }, (_, index) =>
    mappingStatement({
      opinionSlugId: `item${String(index)}`,
      text: `Statement ${String(index)}`,
    }),
  );
  await mockMappingCounts({
    page,
    opinionCount: items.length,
    participantCount: 1,
  });
  await page.route("**/opinion/fetch-page", (route) =>
    route.fulfill({ json: { items, nextCursor: null } }),
  );
  const report = Promise.withResolvers<undefined>();
  await page.route(`**${mappingReportPath}`, async (route) => {
    await report.promise;
    await route.continue();
  });
  await openInteractivePage({ page, path: "/activity/activity" });
  const main = page.getByRole("main");
  const analysis = main.getByRole("link", {
    name: en.draft_preview_analysis,
    exact: true,
  });
  const statements = main.getByRole("link", {
    name: en.prioritization_analysis_statements,
    exact: true,
  });
  await main
    .getByText("Statement 15", { exact: true })
    .scrollIntoViewIfNeeded();
  await expect(analysis).not.toBeInViewport();
  const statementTop = await main.evaluate((pane) => {
    pane.scrollTop -= 30;
    return pane.scrollTop;
  });
  await expect(analysis).toBeInViewport({ ratio: 1 });
  expect(statementTop).toBeGreaterThan(1000);
  const height = await main.evaluate((pane) => pane.scrollHeight);
  const space = await page.addStyleTag({
    content: `main > div { min-height: ${String(height)}px; }`,
  });
  let loadingTop: number;
  try {
    // Sample the first loading frame. A retrying viewport assertion alone
    // would also pass after a long animation through empty space.
    const [frame] = await Promise.all([
      page.waitForFunction((label) => {
        const pane = document.querySelector("main");
        if (!pane) return;
        const status = [...pane.querySelectorAll('[role="status"]')].find(
          (node) => node.textContent.trim() === label,
        );
        if (!status) return;
        const bounds = status.getBoundingClientRect();
        const viewport = pane.getBoundingClientRect();
        return {
          top: pane.scrollTop,
          visible:
            bounds.height > 0 &&
            bounds.top >= viewport.top &&
            bounds.bottom <= viewport.bottom,
        };
      }, en.draft_preview_analysis),
      analysis.click(),
    ]);
    const first = await frame.jsonValue();
    if (!first?.visible)
      throw new Error("Analysis opened with the loading indicator offscreen");
    loadingTop = first.top;
    await expect(analysis).toBeInViewport();
  } finally {
    report.resolve(undefined);
    await space.evaluate((node) => {
      node.parentNode?.removeChild(node);
    });
  }
  await expect(
    main.getByRole("button", { name: "Participants: 2" }),
  ).toBeVisible();
  await expect(main).toHaveJSProperty("scrollTop", loadingTop);
  const analysisTop = await main.evaluate((pane) => {
    pane.scrollTop += 80;
    return pane.scrollTop;
  });
  expect(analysisTop).toBeGreaterThan(loadingTop);
  await statements.click();
  await expect(main).toHaveJSProperty("scrollTop", statementTop);
  await analysis.click();
  await expect(main).toHaveJSProperty("scrollTop", analysisTop);
});

test("desktop Analysis aligns short reports and checkpoint changes without adding Back steps", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 3;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openInteractivePage({ page, path: "/activity/activity" });
  const main = page.getByRole("main");
  const analysis = main.getByRole("link", {
    name: en.draft_preview_analysis,
    exact: true,
  });
  const distance = () =>
    main.evaluate((pane) => {
      const bar = pane.querySelector("[data-participant-action-bar]");
      if (!bar) throw new Error("Missing activity tabs");
      return Math.abs(
        bar.getBoundingClientRect().top -
          Math.max(0, pane.getBoundingClientRect().top),
      );
    });
  await expect(analysis).toBeVisible();
  expect(await distance()).toBeGreaterThan(10);
  const overflow = () =>
    main.evaluate((pane) => pane.scrollHeight - pane.clientHeight);
  await expect.poll(overflow).toBe(0);
  await analysis.click();
  await expect.poll(distance).toBeLessThan(1);
  await main.evaluate((pane) => {
    pane.scrollTo({ top: 0, behavior: "instant" });
  });
  await main.getByRole("button", { name: en.polis_controls_previous }).click();
  await expect(page).toHaveURL(/checkpoint=checkpt1/);
  await expect(
    main.getByText(en.polis_controls_start, { exact: true }),
  ).toBeVisible();
  await expect.poll(distance).toBeLessThan(1);
  await page.goBack();
  await expect(page).toHaveURL("/activity/activity");
  await expect(analysis).not.toHaveAttribute("aria-current", "page");
  await expect.poll(overflow).toBe(0);
});

test("localized Analysis replaces subtabs and restores its own history entry", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  projectApi.mappingReportParticipants = 2;
  const activity = "/fr/activity/activity";
  const analysis = `${activity}?tab=analysis`;
  await page.goto(activity);
  const main = page.getByRole("main");
  const analysisLink = main.getByRole("link", {
    name: fr.draft_preview_analysis,
    exact: true,
  });
  const activityLink = main.getByRole("link", {
    name: fr.prioritization_analysis_statements,
    exact: true,
  });
  await expect.poll(() => projectApi.streams.size).toBe(1);
  await analysisLink.click();
  const statements = main.getByRole("button", {
    name: fr.prioritization_analysis_statements,
    exact: true,
  });
  await expect(
    main.getByRole("button", {
      name: fr.polis_controls_pause,
      exact: true,
    }),
  ).toBeVisible();
  await statements.press("Enter");
  await expect(page).toHaveURL(`${analysis}&view=statements`);
  await expect(statements).toBeFocused();
  // Give the small HTTP fixture enough pane height to distinguish a restored
  // reading position from a jump to the tab row.
  await page.addStyleTag({
    content: "main article section[aria-labelledby] { min-height: 2200px; }",
  });
  const survey = main.getByRole("button", {
    name: fr.polis_analysis_survey,
    exact: true,
  });
  await survey.click();
  await expect(page).toHaveURL(`${analysis}&view=survey`);
  const readingPosition = await main.evaluate((element) => {
    const top = element.scrollTop + 740;
    element.scrollTo({ top, behavior: "instant" });
    return top;
  });
  await expect
    .poll(() => main.evaluate((element) => element.scrollTop))
    .toBe(readingPosition);
  await statements.evaluate((element) => {
    element.focus({ preventScroll: true });
  });
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${analysis}&view=statements`);
  await survey.evaluate((element) => {
    element.focus({ preventScroll: true });
  });
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${analysis}&view=survey`);
  await expect
    .poll(() => main.evaluate((element) => element.scrollTop))
    .toBe(readingPosition);
  const heading = main.getByRole("heading", {
    name: fr.polis_analysis_survey_results,
  });
  await expect(heading).not.toBeInViewport();
  // The secondary navigation must not cover the main activity links.
  await activityLink.click({ trial: true });
  await page.keyboard.press("Enter");
  const tabs = main
    .getByRole("navigation", {
      name: fr.polis_analysis_sections,
    })
    .filter({
      has: page.getByRole("button", {
        name: fr.polis_analysis_survey,
        exact: true,
      }),
    });
  await expect(tabs).toBeInViewport();
  await expect(heading).toBeInViewport();
  await expect(survey).toBeFocused();

  await page.goBack();
  await expect(page).toHaveURL(activity);
  // popstate changes the URL before the outgoing Analysis controls unmount.
  await expect(activityLink).toHaveAttribute("aria-current", "page");
  await expect(survey).toHaveCount(0);
  await page.goForward();
  await expect(page).toHaveURL(`${analysis}&view=survey`);
  await expect(survey).toHaveAttribute("aria-current", "page");
  await expect(survey).toBeFocused();
  await activityLink.click();
  await expect(page).toHaveURL(activity);
  await expect(activityLink).toHaveAttribute("aria-current", "page");
  await page.goForward();
  await expect(page).toHaveURL(`${analysis}&view=survey`);
  await expect(survey).toHaveAttribute("aria-current", "page");
  // This time the Activity link, not the selected section, owned focus.
  await expect(activityLink).toBeFocused();
  await page
    .getByRole("banner")
    .getByRole("link", { name: fr.participant_activity_back, exact: true })
    .click();
  await expect(page).toHaveURL(activity);
  await page.goForward();
  await expect(page).toHaveURL(`${analysis}&view=survey`);

  const deepLink = `${analysis}&view=statements&checkpoint=checkpt1`;
  await page.goto(`${deepLink}&from=notification`);
  await expect(
    main.getByRole("button", {
      name: fr.polis_controls_live_label,
      exact: true,
    }),
  ).toBeVisible();
  await expect(statements).toHaveAttribute("aria-current", "page");
  await activityLink.click();
  await expect(page).toHaveURL(activity);
  await expect(activityLink).toHaveAttribute("aria-current", "page");
  await analysisLink.click();
  await expect(page).toHaveURL(deepLink);
  await expect(statements).toHaveAttribute("aria-current", "page");
});

async function mockGatheringCollection({
  page,
  projectApi,
  size,
  delayTail,
}: {
  page: Page;
  projectApi: ProjectApi;
  size: number;
  delayTail: boolean;
}) {
  const fieldId = firstVersion;
  projectApi.allowSignedRead = true;
  await provisionSignedInDevice(page);
  await page.route("**/content-translation/request", (route) =>
    route.fulfill({
      json: {
        success: true,
        subject: {
          kind: "gathering_response",
          conversationSlugId: "activity",
          responseSlugId: "r1",
          sourceVersion: firstVersion,
        },
        content: {
          kind: "original_only",
          sourceVersion: firstVersion,
          initialMode: "original",
          variants: {
            original: { answers: [{ fieldId, value: "Proposition" }] },
          },
        },
      } satisfies PostApiV1ContentTranslationRequestResponse,
    }),
  );
  await page.route(
    "**/api/v1/conversation/participant/gathering/report",
    (route) =>
      route.fulfill({
        json: {
          gatheringMode: "new",
          allowNewResponses: true,
          responseVisibility: "everyone",
          responseFormat: [
            { fieldId, label: "Idea", required: true, characterLimit: 100 },
          ],
          fieldDisplayContent: [],
          isClosed: false,
          hasConfiguredSurvey: false,
          responseCount: size,
          participantCount: size,
        } satisfies PostApiV1ConversationParticipantGatheringReportResponse,
      }),
  );
  const cursors: (number | undefined)[] = [];
  let generation = 1;
  const ids = Array.from({ length: size }, (_, index) => size - index);
  const delayed = Promise.withResolvers<undefined>();
  let signed = false;
  const checks: number[] = [];
  function version({ revision, offset }: { revision: string; offset: number }) {
    return `${revision}_${String(offset)}`.padStart(43, "0");
  }
  await page.route(
    "**/api/v1/conversation/participant/gathering/responses/check",
    async (route) => {
      expect(route.request().headers().authorization).toBeTruthy();
      expect(route.request().headers()["x-agora-display-language-source"]).toBe(
        "request",
      );
      const { pageVersions } = z
        .object({
          conversationSlugId: z.literal("activity"),
          pageVersions: z.array(z.string().length(43)).min(2),
        })
        .parse(route.request().postDataJSON());
      checks.push(pageVersions.length);
      const current = pageVersions.every(
        (known, index) =>
          known ===
          version({ revision: String(generation), offset: index * 100 }),
      );
      await route.fulfill({
        json: { status: current ? "current" : "changed" },
      });
    },
  );
  await page.route("**/api/v1/gathering/responses/list", async (route) => {
    signed ||= !!route.request().headers().authorization;
    expect(route.request().headers()["x-agora-display-language-source"]).toBe(
      "request",
    );
    const { beforeResponseId, limit } = z
      .object({
        view: z.literal("public"),
        beforeResponseId: z.number().optional(),
        limit: z.int().positive(),
      })
      .parse(route.request().postDataJSON());
    cursors.push(beforeResponseId);
    const current = String(generation);
    if (delayTail && beforeResponseId && generation === 1)
      await delayed.promise;
    // The cursor still works after its response has been withdrawn.
    const remaining =
      beforeResponseId === undefined
        ? ids
        : ids.filter((id) => id < beforeResponseId);
    const items = remaining.slice(0, limit);
    await route.fulfill({
      json: {
        accessibleCount: ids.length,
        participantResponseCount: ids.length,
        pageVersion: version({
          revision: current,
          offset: ids.length - remaining.length,
        }),
        nextCursor: remaining.length > limit ? items.at(-1) : undefined,
        responses: items.map((id) => {
          const value =
            id === 1
              ? `Edited tail ${current}`
              : `Idea ${String(id)} v${current}`;
          return {
            responseSlugId: `r${String(id)}`,
            sourceVersion: firstVersion,
            savedAt: id === 1 ? "2026-03-01T00:00:00Z" : "2026-01-01T00:00:00Z",
            isOwn: false,
            answers: [{ fieldId, value: "Original" }],
            displayContent: {
              mode: "translated",
              status: "available",
              sourceVersion: firstVersion,
              content: { answers: [{ fieldId, value }] },
              translationControl:
                id === 1
                  ? {
                      alternateMode: "original",
                      canRequestAlternate: true,
                      status: "completed",
                    }
                  : null,
            },
          };
        }),
      } satisfies PostApiV1GatheringResponsesListResponse,
    });
  });
  function activityStreams() {
    return [...projectApi.streams].filter(([, topics]) =>
      topics.includes("conversation:activity"),
    );
  }
  function wake() {
    generation++;
    for (const [stream] of activityStreams())
      stream.write(
        `event: gathering_responses_updated\ndata: ${JSON.stringify({
          conversationSlugId: "activity",
          timestamp: Date.now(),
        })}\n\n`,
      );
  }
  return {
    cursors,
    checks,
    ids,
    delayed,
    wake,
    activityStreams,
    isSigned: () => signed,
  };
}

if (process.env.PROFILE_READS === "1") {
  test("profile reads: Gathering search and idle refresh", async ({
    page,
    projectApi,
  }) => {
    test.setTimeout(65_000);
    const size = 1001;
    await mockParticipantWorkspace(page);
    await page.route("**/conversation/participant/gathering/read", (route) =>
      route.fulfill({
        json: {
          canStart: true,
          confirmed: false,
        } satisfies PostApiV1ConversationParticipantGatheringReadResponse,
      }),
    );
    await page.route("**/conversation/submission/read", (route) =>
      route.fulfill({
        json: {
          approvalRequired: false,
          submissions: [],
        } satisfies PostApiV1ConversationSubmissionReadResponse,
      }),
    );
    const { checks, cursors } = await mockGatheringCollection({
      page,
      projectApi,
      size,
      delayTail: false,
    });
    await openInteractivePage({
      page,
      path: "/activity/activity?tab=analysis",
    });
    await expect(page.getByText(`Idea ${String(size)} v1`)).toBeVisible();
    const search = page.getByRole("searchbox", {
      name: en.authoring_search_responses,
    });
    await observeApi({
      page,
      phase: "gathering/search",
      async run() {
        await search.fill("Edited tail");
        await expect(page.getByText("Edited tail 1")).toBeVisible();
      },
    });
    cursors.length = 0;
    await observeApi({
      page,
      phase: "gathering/idle-17s",
      run: () => wait(17_000),
    });
    expect(checks).toContain(11);
    expect(cursors).toEqual([]);
    await expect(page.getByText("Edited tail 1")).toBeVisible();
  });
}

test("Gathering refreshes only the requested window and searches all translated responses", async ({
  page,
  projectApi,
}) => {
  const { cursors, checks, ids, delayed, wake, activityStreams, isSigned } =
    await mockGatheringCollection({
      page,
      projectApi,
      size: 101,
      delayTail: true,
    });
  await page.goto("/activity/activity?tab=analysis");
  await expect.poll(isSigned).toBe(true);
  await expect(page.getByText("Idea 101 v1")).toBeVisible();
  await expect.poll(activityStreams).toHaveLength(1);
  const list = page.getByRole("group", { name: en.gathering_analysis_all });
  const next = list.getByRole("button", {
    name: en.authoring_next,
    exact: true,
  });
  for (let i = 0; i < 3; i++) await next.click();
  await expect(list.getByText("Idea 6 v1")).toBeVisible();
  expect(cursors).not.toContain(2);
  await next.click();
  await expect.poll(() => cursors.at(-1)).toBe(2);
  wake();
  await expect(list.getByText("Edited tail 2")).toBeVisible();
  delayed.resolve(undefined);
  const search = page.getByRole("searchbox", {
    name: en.authoring_search_responses,
  });
  await search.fill("idea");
  await search.clear();
  await expect(list.getByText("Idea 101 v2")).toBeVisible();
  cursors.length = 0;
  wake();
  await expect(list.getByText("Idea 101 v3")).toBeVisible();
  expect(cursors).toEqual([undefined]);
  await search.fill("EDITED");
  await expect(list.getByText("Edited tail 3")).toBeVisible();
  expect(cursors).toEqual([undefined, 2]);
  await list
    .getByRole("button", { name: en.participant_translation_show_original })
    .click();
  await expect(list.getByRole("article")).toHaveCount(0);
  await search.fill("proposition");
  await expect(list.getByText("Proposition")).toBeVisible();
  await list
    .getByRole("button", { name: en.participant_translation_show_translation })
    .click();
  await search.clear();
  await page
    .getByRole("combobox", { name: en.gathering_analysis_sort })
    .click();
  await page
    .getByRole("option", { name: en.gathering_analysis_newest })
    .click();
  await expect(list.getByRole("article").first()).toContainText(
    "Edited tail 3",
  );
  await page
    .getByRole("combobox", { name: en.gathering_analysis_sort })
    .click();
  await page.getByRole("option", { name: en.gathering_analysis_added }).click();
  wake();
  await expect(list.getByText("Idea 101 v4")).toBeVisible();
  for (let i = 0; i < 3; i++) await next.click();
  await list.getByRole("button", { name: /Response 96 of 101/u }).click();
  const reader = page.getByRole("dialog");
  for (let i = 0; i < 5; i++)
    await reader.getByRole("button", { name: en.authoring_next }).click();
  await expect(reader.getByText("Edited tail 4")).toBeVisible();
  // Remove the open response and another on the page behind the reader.
  ids.pop();
  ids.splice(ids.indexOf(20), 1);
  wake();
  await expect(
    reader.getByText(en.notification_contribution_unavailable),
  ).toBeVisible();
  await expect(reader.getByText("Edited tail 4")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(list.getByRole("article").nth(9)).toContainText(
    en.notification_contribution_unavailable,
  );
  await expect(list.getByRole("article").nth(10)).toContainText("Idea 19 v5");
  expect(checks).toContain(2);
});

test("Gathering retires a searched collection when the window check loses access", async ({
  page,
  projectApi,
}) => {
  const { cursors, wake, activityStreams } = await mockGatheringCollection({
    page,
    projectApi,
    size: 101,
    delayTail: false,
  });
  await page.goto("/activity/activity?tab=analysis");
  await expect.poll(activityStreams).toHaveLength(1);
  await page
    .getByRole("searchbox", { name: en.authoring_search_responses })
    .fill("Edited tail");
  const response = page.getByText("Edited tail 1");
  await expect(response).toBeVisible();
  cursors.length = 0;
  let attempts = 0;
  await page.route(
    "**/api/v1/conversation/participant/gathering/responses/check",
    (route) => {
      attempts++;
      return attempts === 1
        ? route.fulfill({ status: 503 })
        : route.fulfill({ json: { status: "restricted" } });
    },
  );
  wake();
  await expect.poll(() => attempts).toBe(2);
  await expect(response).toHaveCount(0);
  expect(cursors).toEqual([]);
});

async function mockGatheringForm(page: Page) {
  await page.route(
    "**/api/v1/conversation/participant/gathering/report",
    (route) =>
      route.fulfill({
        json: {
          gatheringMode: "new",
          allowNewResponses: true,
          responseVisibility: "facilitators",
          responseFormat: [
            {
              fieldId: firstVersion,
              label: "Idea",
              required: true,
              characterLimit: 100,
            },
          ],
          fieldDisplayContent: [],
          isClosed: false,
          hasConfiguredSurvey: false,
          responseCount: 0,
          participantCount: 0,
          collectionRestriction: "facilitators_only",
        } satisfies PostApiV1ConversationParticipantGatheringReportResponse,
      }),
  );
}

function gatheringResponse() {
  const answers = [{ fieldId: firstVersion, value: "More shade" }];
  return {
    responseSlugId: "shade",
    sourceVersion: firstVersion,
    savedAt: "2026-01-08T12:00:00Z",
    isOwn: true,
    answers,
    displayContent: {
      mode: "original",
      status: "available",
      sourceVersion: firstVersion,
      content: { answers },
      translationControl: null,
    },
  } satisfies PostApiV1ConversationParticipantGatheringReadResponse["response"];
}

test("Gathering keeps a response through an outage but never restores it after denial", async ({
  page,
  projectApi,
}) => {
  projectApi.allowSignedRead = true;
  await provisionSignedInDevice(page);
  await mockGatheringForm(page);
  let status = 200;
  await page.route("**/participant/gathering/read", (route) =>
    status === 200
      ? route.fulfill({
          json: {
            canStart: false,
            confirmed: true,
            response: gatheringResponse(),
          } satisfies PostApiV1ConversationParticipantGatheringReadResponse,
        })
      : route.fulfill({ status, headers: { "Retry-After": "30" } }),
  );
  await openInteractivePage({
    page,
    path: `${brandedActivity}?tab=analysis&view=own`,
  });
  const answer = page.getByText("More shade", { exact: true });
  const retry = page
    .getByRole("main")
    .getByRole("button", { name: en.auth_retry });
  await expect(answer).toBeVisible();
  status = 503;
  await page.evaluate(() => {
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
  });
  await expect(retry).toBeEnabled();
  await expect(answer).toBeVisible();
  status = 403;
  await retry.click();
  await expect(answer).toBeHidden();
  status = 503;
  const failed = page.waitForResponse(
    (response) =>
      response.url().endsWith("/participant/gathering/read") &&
      response.status() === 503,
  );
  await retry.click();
  await failed;
  await expect(retry).toBeEnabled();
  await expect(answer).toBeHidden();
});

test("Gathering retries the personal response and review together until one recovers", async ({
  page,
  projectApi,
}) => {
  projectApi.allowSignedRead = true;
  await provisionSignedInDevice(page);
  await mockGatheringForm(page);
  let responses = 0;
  let reviews = 0;
  const release = Promise.withResolvers<undefined>();
  await page.route("**/participant/gathering/read", async (route) => {
    if (++responses === 1) return route.fulfill({ status: 400 });
    await release.promise;
    return route.fulfill({ json: { canStart: true, confirmed: false } });
  });
  await page.route("**/conversation/submission/read", (route) =>
    ++reviews < 3
      ? route.fulfill({ status: 400 })
      : route.fulfill({ json: { approvalRequired: false, submissions: [] } }),
  );
  await openInteractivePage({ page, path: brandedActivity });
  const retry = page
    .getByRole("main")
    .getByRole("button", { name: en.auth_retry });
  try {
    await expect.poll(() => [responses, reviews]).toEqual([1, 1]);
    await expect(retry).toHaveAccessibleDescription(
      en.participant_conversation_load_error,
    );
    await retry.press("Enter");
    await expect.poll(() => [responses, reviews]).toEqual([2, 2]);
    await expect(retry).toHaveAttribute("aria-busy", "true");
  } finally {
    release.resolve(undefined);
  }
  await expect(retry).toBeEnabled();
  await expect(retry).toBeFocused();
  await retry.press("Enter");
  await expect(page.getByRole("textbox", { name: "Idea" })).toBeVisible();
  await expect(retry).toHaveCount(0);
  expect(responses).toBe(2);
});

test("Gathering onboarding submits the original answers once when the account can start", async ({
  page,
  projectApi,
}) => {
  projectApi.allowSignedRead = true;
  await requireParticipantLogin(page);
  await mockGatheringForm(page);
  const response = gatheringResponse();
  const { answers } = response;
  const writes: unknown[] = [];
  await page.route("**/conversation/submission/read", (route) =>
    route.fulfill({ json: { approvalRequired: false, submissions: [] } }),
  );
  await page.route("**/participant/gathering/read", (route) =>
    route.fulfill({
      json: {
        canStart: !writes.length,
        confirmed: false,
        response: writes.length ? response : undefined,
      },
    }),
  );
  const submission = Promise.withResolvers<undefined>();
  await page.route("**/participant/gathering/save", async (route) => {
    writes.push(route.request().postDataJSON());
    await submission.promise;
    return route.fulfill({ json: response });
  });
  await openInteractivePage({ page, path: brandedActivity });
  await page.getByRole("textbox", { name: "Idea" }).fill("More shade");
  const submit = page.getByRole("button", {
    name: en.participant_gather_submit,
  });
  await submit.click();
  try {
    await completeEmailLogin({ page, labels: en });
    await expect(submit).toHaveAttribute("aria-busy", "true");
    await expect(page.getByText(en.participant_gather_submitted)).toHaveCount(
      0,
    );
  } finally {
    submission.resolve(undefined);
  }
  await expect(page.getByText(en.participant_gather_submitted)).toBeVisible();
  expect(writes).toMatchObject([{ change: { action: "submit", answers } }]);
});

test("Gathering waits for a confirmed signed-out session before showing no personal response", async ({
  page,
  projectApi,
}) => {
  await provisionExistingDevice(page);
  const discovery = Promise.withResolvers<undefined>();
  await page.route("**/auth/session", async (route) => {
    await discovery.promise;
    await route.fulfill({ status: 503 });
  });
  await mockGatheringForm(page);
  const empty = page.getByText(en.participant_gather_no_response);
  try {
    await page.goto("/activity/activity?tab=analysis&view=own");
    await expect(
      page.getByRole("button", {
        name: en.authoring_response_preview,
        exact: true,
      }),
    ).toHaveAttribute("aria-current", "page");
    await expect(empty).toHaveCount(0);
  } finally {
    discovery.resolve(undefined);
  }
  await expect(
    page
      .getByRole("main")
      .getByRole("status")
      .filter({ hasText: en.auth_session_error }),
  ).toBeVisible();
  await expect(empty).toHaveCount(0);
  await mockSession({ page, session: { kind: "signed-out" } });
  await page
    .getByRole("banner")
    .getByRole("button", { name: en.auth_retry })
    .click();
  await expect.poll(() => projectApi.streams.size).toBe(1);
  await expect(empty).toBeVisible();
});

test("description controls stay independent of whole-card activity links", async ({
  page,
  projectApi,
}) => {
  projectApi.singleCard = true;
  projectApi.cardDescription =
    "Tell us about your street.\n\nWhere do you cross?\n\nWhat would make it safer?";
  const card = page.getByRole("article");
  const description = card.getByText(projectApi.cardDescription);
  const height = () => description.evaluate((element) => element.clientHeight);
  const more = card.getByRole("button", { name: en.common_see_more });
  const less = card.getByRole("button", { name: en.common_see_less });
  for (const address of [invitation, listedAddress]) {
    const path = `/project/${address}`;
    await openInteractivePage({ page, path });
    await expect(more).toBeVisible();
    const collapsedHeight = await height();
    await more.click();
    await expect(less).toHaveAttribute("aria-expanded", "true");
    expect(await height()).toBeGreaterThan(collapsedHeight);
    await less.press("Enter");
    await expect(more).toBeFocused();
    expect(await height()).toBe(collapsedHeight);
    await expect(page).toHaveURL(path);
    await card.click({ position: { x: 12, y: 12 } });
    await expect(page).toHaveURL(
      address === listedAddress ? brandedActivity : path,
    );
  }
});

const replacementOverview = {
  project: {
    sourceVersion: "1b907977-39d3-4dcc-a528-7dfb0e1e0003",
    publicSlug: listedAddress,
    title: "New neighbourhood",
    attributions: [],
    conversationCount: 1,
    participationCount: 0,
    voteCount: 0,
  },
  conversations: [],
} satisfies PostApiV1ProjectParticipantPageFetchResponse;

test("public activities stay visible and search waits for the signed overview to recover", async ({
  page,
  projectApi,
}) => {
  projectApi.singleCard = true;
  projectApi.allowSignedRead = true;
  await mockSession({
    page,
    session: { kind: "guest", userId: signedInSession.userId },
  });
  await page.route(`**${firstPath}`, (route) =>
    route.fulfill({ status: 503, json: {} }),
  );
  await page.goto(`/project/${listedAddress}`);
  const search = page.getByRole("search", {
    name: en.participant_project_search,
  });
  const retry = page.getByRole("button", {
    name: en.project_create_retry,
    exact: true,
  });
  await expect(retry).toBeEnabled();
  await expect(
    page.getByRole("link", { name: "Neighbourhood notebook" }),
  ).toBeVisible();
  await expect(search.getByRole("searchbox")).toBeDisabled();
  await expect(search.getByRole("button")).toBeDisabled();
  await page.unroute(`**${firstPath}`);
  await retry.click();
  await expect(search.getByRole("searchbox")).toBeEnabled();
  await expect(search.getByRole("button")).toBeEnabled();
});

test("project totals update without refetching cards and recover on a structural change", async ({
  page,
  projectApi,
}) => {
  projectApi.singleCard = true;
  await openInteractivePage({ page, path: `/project/${listedAddress}` });
  await expect(page.getByTitle("Participations: 1,234")).toBeVisible();
  const sourceVersion = "0581fb22-f0a0-4790-9722-28a77c118851";
  await expect
    .poll(() => [...projectApi.streams.values()])
    .toEqual([[`project:${sourceVersion}`]]);
  const [stream] = projectApi.streams.keys();
  const stats = {
    sourceVersion,
    participationCount: 1235,
    voteCount: 5679,
    conversationCount: 1,
    cards: [],
  };
  stream.write(
    `event: project_stats_updated\ndata: ${JSON.stringify(stats)}\n\n`,
  );
  await expect(page.getByTitle("Participations: 1,235")).toBeVisible();
  await expect(page.getByTitle("Votes: 5,679")).toBeVisible();
  expect(projectApi.requests).toHaveLength(1);
  projectApi.participationCount = 1236;
  stream.write(
    `event: project_changed\ndata: ${JSON.stringify({ sourceVersion })}\n\n`,
  );
  await expect(page.getByTitle("Participations: 1,236")).toBeVisible();
  projectApi.participationCount = 1237;
  stream.end();
  await expect(page.getByTitle("Participations: 1,237")).toBeVisible();
  expect(projectApi.streamConnections).toBe(2);
  projectApi.singleCard = false;
  projectApi.participationCount = 1238;
  const [reconnected] = projectApi.streams.keys();
  reconnected.write(
    `event: project_stats_updated\ndata: ${JSON.stringify({ ...stats, conversationCount: 2 })}\n\n`,
  );
  await expect(page.getByTitle("Participations: 1,238")).toBeVisible();
});

test("a project search recovers from a reused address with the new overview and the same input", async ({
  page,
  projectApi,
}) => {
  projectApi.singleCard = true;
  await openInteractivePage({ page, path: `/project/${listedAddress}` });
  const search = page.getByRole("searchbox", { name: "Search activities" });
  await expect(search).toBeVisible();
  await page.route(`**${firstPath}`, (route) =>
    route.fulfill({ json: replacementOverview }),
  );
  const searches: unknown[] = [];
  await page.route(`**${nextPath}`, (route) => {
    searches.push(route.request().postDataJSON());
    return searches.length === 1
      ? route.fulfill({ status: 409, json: {} })
      : route.fulfill({ json: { conversations: [] } });
  });
  await search.fill("flowers");
  await search.press("Enter");
  await expect(
    page.getByRole("heading", { name: "New neighbourhood" }),
  ).toBeVisible();
  await expect(
    page.getByText(en.participant_project_search_empty),
  ).toBeVisible();
  await expect(search).toHaveValue("flowers");
  await expect(
    page.getByTitle("Participations: 0").getByText("0", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByTitle("Votes: 0").getByText("0", { exact: true }),
  ).toBeVisible();
  expect(searches).toEqual([
    {
      projectAddress: listedAddress,
      expectedIdentity: "0581fb22-f0a0-4790-9722-28a77c118851",
      search: "flowers",
    },
    {
      projectAddress: listedAddress,
      expectedIdentity: replacementOverview.project.sourceVersion,
      search: "flowers",
    },
  ]);
});

test("a short project automatically continues and keeps its first card on failure", async ({
  page,
  projectApi,
}) => {
  await page.goto(`/project/${listedAddress}`);
  const retry = page.getByRole("button", {
    name: en.project_create_retry,
    exact: true,
  });
  await expect(retry).toBeEnabled();
  expect(projectApi.nextAttempts).toBe(2);
  await expect(
    page.getByRole("heading", { name: "Neighbourhood notebook" }),
  ).toBeVisible();
  await retry.click();
  await expect(
    page.getByRole("heading", { name: "Square choices" }),
  ).toBeVisible();
});

const projectTest = test.extend({ viewport: { width: 1024, height: 280 } });

projectTest(
  "signed-out project reads are localized in SSR and paginate after hydration",
  async ({ page, projectApi }) => {
    const { requests } = projectApi;
    const response = await page.goto(`/project/${listedAddress}`);
    const html = await response?.text();
    expect(html).toContain("The neighbourhood");
    expect(html).toContain("Participations: 1,234");
    expect(html).toContain("Votes: 5,678");
    await expect(
      page.getByRole("heading", { name: "The neighbourhood" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Neighbourhood notebook" }),
    ).toHaveJSProperty("href", new URL(brandedActivity, page.url()).href);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const loadMore = page.getByRole("button", { name: "Load more" });
    await expect(loadMore).toBeEnabled({ timeout: 20_000 });
    expect(requests.map(({ fromBrowser }) => fromBrowser)).toEqual([false]);
    await loadMore.click();
    const retry = page.getByRole("button", {
      name: en.project_create_retry,
      exact: true,
    });
    await expect(retry).toBeEnabled();
    expect(projectApi.nextAttempts).toBe(2);
    await expect(
      page.getByRole("heading", { name: "Neighbourhood notebook" }),
    ).toBeVisible();
    await retry.press("Enter");
    const closing = page
      .getByRole("article")
      .filter({ hasText: "Square choices" });
    await expect(closing).toBeVisible();
    await expect(closing.getByRole("link")).toHaveCount(0);
    const activity = page.getByRole("link", { name: "Neighbourhood notebook" });
    const activityPageHeading = page.getByRole("heading", {
      name: "Neighbourhood notebook",
      exact: true,
      level: 1,
    });
    await activity.focus();
    await activity.click();
    await expect(page).toHaveURL(brandedActivity);
    await expect(activityPageHeading).toBeVisible();
    const readsBeforeBack = requests.length;
    await page.goBack();
    await expect(closing).toBeVisible();
    await expect(activity).toBeFocused();
    expect(requests.length).toBe(readsBeforeBack);
    await page.goForward();
    await expect(page).toHaveURL(brandedActivity);
    await expect(activityPageHeading).toBeVisible();
    await page.goBack();
    await expect(closing).toBeVisible();
    await expect(activity).toBeFocused();

    const search = page.getByRole("searchbox", { name: "Search activities" });
    await search.fill("square choices");
    await expect(search).toHaveValue("square choices");
    await expect(page.getByRole("article")).toHaveCount(2);
    await search.press("Enter");
    await expect(page.getByRole("article")).toHaveCount(1);
    await expect(closing).toBeVisible();
    await expect(
      page
        .getByTitle("Participations: 1,234")
        .getByText("1,234", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByTitle("Votes: 5,678").getByText("5,678", { exact: true }),
    ).toBeVisible();

    await page
      .getByRole("banner")
      .getByRole("button", { name: /language/i })
      .click();
    await page.getByRole("button", { name: "Français", exact: true }).click();
    await expect(page).toHaveURL(`/fr/project/${listedAddress}`);
    const localized = await page.reload();
    expect(await localized?.text()).toContain("Le quartier");
    await expect(
      page.getByRole("heading", { name: "Le quartier" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Carnet du quartier" }),
    ).toHaveJSProperty(
      "href",
      new URL(`/fr${brandedActivity}`, page.url()).href,
    );
    await expect(
      page.getByRole("button", { name: fr.explore_load_more }),
    ).toBeEnabled();
    await page.getByRole("main").getByRole("searchbox").fill("unpublished");
    await page
      .getByRole("button", { name: fr.explore_search, exact: true })
      .click();
    await expect(page.getByRole("main")).toContainText("Projet introuvable");
    await expect(page.getByRole("article")).toHaveCount(0);

    const invited = await page.goto(`/fr/project/${invitation}`);
    expect(invited?.headers()["referrer-policy"]).toBe("no-referrer");
    expect(invited?.headers()["cache-control"]).toContain("no-store");
    expect((await invited?.text())?.split("</head>")[0]).not.toContain(
      invitation,
    );
    await expect(
      page.getByRole("heading", { name: "Carnet du quartier" }),
    ).toBeVisible();
    await expect(page.getByRole("article").getByRole("link")).toHaveCount(0);
    expect(requests.every(({ auth }) => auth === undefined)).toBe(true);
    expect(requests.some(({ language }) => language === "fr")).toBe(true);
  },
);

projectTest(
  "a visitor recovers a lost translation reply by reading, and switches unindexed summaries without a request",
  async ({ page, projectApi }) => {
    projectApi.projectTranslation = {
      sourceVersion: firstVersion,
      mode: "original",
      status: "not_requested",
    };
    projectApi.singleCard = true;
    projectApi.cardTranslation = {
      sourceVersion: firstVersion,
      mode: "translated",
      status: "completed",
      alternate: { title: "Notebook", bodyPlainText: "My observations." },
    };
    const writes: unknown[] = [];
    await page.route(`**${translationPath}`, async (route) => {
      const request = route.request();
      const body: unknown = request.postDataJSON();
      writes.push({
        body,
        language: request.headers()["accept-language"],
        signed: /^Bearer .+/.test(request.headers().authorization),
      });
      projectApi.projectTranslation = {
        sourceVersion: firstVersion,
        mode: "original",
        status: "pending",
      };
      await route.abort("connectionreset");
    });
    await openInteractivePage({ page, path: `/fr/project/${invitation}` });
    const main = page.getByRole("main");
    const card = main.getByRole("article");
    const showOriginal = card.getByRole("button", {
      name: fr.participant_translation_show_original,
    });
    await showOriginal.press("Enter");
    await expect(card.getByRole("heading", { name: "Notebook" })).toBeVisible();
    await expect(card).toContainText("My observations.");
    await expect(card.getByRole("link")).toHaveCount(0);
    const cardSwitch = card.getByRole("button", {
      name: fr.participant_translation_show_translation,
    });
    await expect(cardSwitch).toBeFocused();
    await cardSwitch.press("Space");
    await expect(
      card.getByRole("heading", { name: "Carnet du quartier" }),
    ).toBeVisible();
    expect(writes).toEqual([]);
    expect(projectApi.requests).toHaveLength(1);

    const header = main.locator("header").first();
    await header
      .getByRole("button", {
        name: fr.participant_translation_show_translation,
      })
      .click();
    const check = header.getByRole("button", {
      name: fr.project_create_check_again,
    });
    await expect(check).toBeEnabled();
    await expect(
      header.getByRole("heading", { name: "Le quartier" }),
    ).toBeVisible();
    await expect(header).toContainText(fr.participant_translation_translating);
    projectApi.projectTranslation = {
      sourceVersion: firstVersion,
      mode: "original",
      status: "completed",
      alternate: { title: "The neighbourhood", subtitle: "Local news" },
    };
    await check.press("Enter");
    await expect(
      header.getByRole("heading", { name: "The neighbourhood" }),
    ).toBeVisible();
    await expect(header).toContainText("Local news");
    await expect(header).not.toContainText("Notre place.");
    await header
      .getByRole("button", { name: fr.participant_translation_show_original })
      .click();
    await expect(header).toContainText("Notre place.");
    expect(writes).toEqual([
      {
        body: {
          subject: { kind: "project", projectAddress: invitation },
          sourceVersion: firstVersion,
        },
        language: "fr",
        signed: true,
      },
    ]);
  },
);

projectTest(
  "an indexed translation control stays separate from its branded activity link",
  async ({ page, projectApi }) => {
    projectApi.singleCard = true;
    projectApi.cardTranslation = {
      sourceVersion: firstVersion,
      mode: "original",
      status: "not_requested",
    };
    projectApi.conversationTranslation = {
      sourceVersion: firstVersion,
      mode: "translated",
      status: "completed",
      alternate: {
        title: "Carnet original",
        bodyHtml: "<p>Corps original.</p>",
      },
    };
    const writes: unknown[] = [];
    await page.route(`**${translationPath}`, async (route) => {
      writes.push(route.request().postDataJSON());
      projectApi.cardTranslation = {
        sourceVersion: firstVersion,
        mode: "original",
        status: "completed",
        alternate: { title: "Notebook", bodyPlainText: "A summary." },
      };
      await route.fulfill({
        json: {
          status: "available",
        } satisfies PostApiV1ParticipantTranslationRequestResponse,
      });
    });
    await page.goto(`/fr/project/${listedAddress}`);
    const card = page.getByRole("main").getByRole("article");
    await card
      .getByRole("button", {
        name: fr.participant_translation_show_translation,
      })
      .click();
    await expect(card).toContainText("A summary.");
    await expect(page).toHaveURL(`/fr/project/${listedAddress}`);
    await card.getByRole("link", { name: "Notebook" }).press("Enter");
    await expect(page).toHaveURL(`/fr${brandedActivity}`);
    const header = page.getByRole("main").locator("header").first();
    await header
      .getByRole("button", { name: fr.participant_translation_show_original })
      .press("Space");
    await expect(
      header.getByRole("heading", { name: "Carnet original" }),
    ).toBeVisible();
    await expect(header).toContainText("Corps original.");
    await header
      .getByRole("button", {
        name: fr.participant_translation_show_translation,
      })
      .click();
    await expect(
      header.getByRole("heading", { name: "Neighbourhood notebook" }),
    ).toBeVisible();
    expect(writes).toEqual([
      {
        subject: {
          kind: "conversation",
          conversationSlugId: "activity",
          publicSlug: listedAddress,
        },
        sourceVersion: firstVersion,
      },
    ]);
  },
);

projectTest(
  "an old request cannot switch a project header after its text was edited in place",
  async ({ page, projectApi }) => {
    projectApi.projectTranslation = {
      sourceVersion: firstVersion,
      mode: "original",
      status: "not_requested",
    };
    const release = Promise.withResolvers<undefined>();
    const started = Promise.withResolvers<undefined>();
    await page.route(`**${translationPath}`, async (route) => {
      started.resolve(undefined);
      await release.promise;
      await route.fulfill({
        json: {
          status: "available",
        } satisfies PostApiV1ParticipantTranslationRequestResponse,
      });
    });
    await page.goto(`/fr/project/${listedAddress}`);
    const header = page.getByRole("main").locator("header").first();
    await header
      .getByRole("button", {
        name: fr.participant_translation_show_translation,
      })
      .click();
    await started.promise;
    try {
      projectApi.projectTranslation = {
        sourceVersion: "9bf8cda2-1c3e-4465-aa3b-6e17cb6c1b15",
        mode: "original",
        status: "completed",
        alternate: { title: "Edited translation" },
      };
      await page.clock.install();
      await page.clock.fastForward(31_000);
      const refreshed = page.waitForResponse(`**${firstPath}`);
      await page.evaluate(() =>
        window.dispatchEvent(new Event("visibilitychange")),
      );
      await refreshed;
      await expect(
        header.getByRole("button", {
          name: fr.participant_translation_show_translation,
        }),
      ).toBeEnabled();
    } finally {
      release.resolve(undefined);
    }
    await expect(
      header.getByRole("heading", { name: "Le quartier" }),
    ).toBeVisible();
    await header
      .getByRole("button", {
        name: fr.participant_translation_show_translation,
      })
      .press("Enter");
    await expect(
      header.getByRole("heading", { name: "Edited translation" }),
    ).toBeVisible();
    expect(projectApi.requests).toHaveLength(2);
  },
);

test("project Share uses a custom address when available and otherwise the permanent address", async ({
  page,
  context,
  projectApi,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const share = page.locator("main header").first().getByRole("button", {
    name: en.project_detail_share,
    exact: true,
  });
  const menu = page.getByRole("dialog");
  const copy = menu.getByRole("button", {
    name: en.project_workspace_copy_link,
  });
  const clipboard = async () =>
    await page.evaluate(() => navigator.clipboard.readText());

  await openInteractivePage({ page, path: `/project/${invitation}` });
  await share.press("Enter");
  await copy.click();
  await expect(share).toBeFocused();
  expect(await clipboard()).toBe(
    new URL(`/project/${invitation}`, page.url()).href,
  );
  await expect(page.getByText(en.project_share_changed)).toHaveCount(0);

  projectApi.invitationPublicSlug = listedAddress;
  await page.setViewportSize({ width: 375, height: 720 });
  await openInteractivePage({ page, path: `/project/${invitation}` });
  await share.click();
  await expect(copy).toBeVisible();
  await copy.click();
  await expect(share).toBeFocused();
  expect(await clipboard()).toBe(
    new URL(`/project/${listedAddress}`, page.url()).href,
  );
});

test("a refresh that reassigns a public address dismisses the previous project's QR code", async ({
  page,
  projectApi,
}) => {
  projectApi.singleCard = true;
  await openInteractivePage({ page, path: `/project/${listedAddress}` });
  const share = page.locator("main header").first().getByRole("button", {
    name: en.project_detail_share,
    exact: true,
  });
  const release = Promise.withResolvers<undefined>();
  await page.route(`**${firstPath}`, async (route) => {
    await release.promise;
    await route.fulfill({ json: replacementOverview });
  });
  const dialog = page.getByRole("dialog");
  const showQr = dialog.getByRole("button", {
    name: en.project_workspace_show_qr_code,
  });
  try {
    await page.getByRole("button", { name: en.refresh, exact: true }).click();
    await share.press("Enter");
    await showQr.click();
    await expect(dialog.locator("img")).toBeVisible();
  } finally {
    release.resolve(undefined);
  }
  await expect(
    page.getByRole("heading", { name: "New neighbourhood" }),
  ).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(share).toBeFocused();
  const toast = page.getByText(en.project_share_changed);
  await expect(toast).toBeVisible();
  await page.setViewportSize({ width: 375, height: 680 });
  await share.press("Enter");
  await expect(showQr).toBeVisible();
  expect(await toast.count()).toBe(0);
});

test("the Share sheet keeps focus across rotation and closes only after a deliberate pull", async ({
  page,
  projectApi,
}) => {
  projectApi.conversationType = "polis";
  const phone = { width: 375, height: 720 };
  await page.setViewportSize(phone);
  await openInteractivePage({ page, path: "/activity/activity" });
  const share = page.getByRole("main").getByRole("button", {
    name: en.project_detail_share,
    exact: true,
  });
  await share.press("Enter");
  const sheet = page.getByRole("dialog", { name: en.project_detail_share });
  const close = sheet.getByRole("button", { name: en.workspace_dialog_close });
  await expect(close).toBeFocused();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(close).toBeFocused();
  await page.setViewportSize(phone);
  await expect(sheet).toBeInViewport({ ratio: 1 });
  await expect(close).toBeFocused();
  const cross = await close.boundingBox();
  const bounds = await sheet.boundingBox();
  if (!cross || !bounds) throw new Error("Missing Share sheet or close button");
  expect(bounds.y + bounds.height).toBeCloseTo(phone.height, 0);
  // The grip stays centered independently of the visible close button.
  const x = bounds.x + bounds.width / 2;
  const y = cross.y + cross.height / 2;
  expect(cross.x).toBeGreaterThan(x);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 20, { steps: 4 });
  // Horizontal drift after the pull starts must not turn it into a tap.
  await page.mouse.move(x + 50, y + 20);
  const top = () => sheet.evaluate((node) => node.getBoundingClientRect().top);
  await expect.poll(top).toBeCloseTo(bounds.y + 20, 0);
  await page.mouse.up();
  await expect.poll(top).toBeCloseTo(bounds.y, 0);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 110, { steps: 6 });
  await page.mouse.up();
  await expect(sheet).toBeHidden();
  await expect(share).toBeFocused();
});

test("a direct visit opens the parent and makes the visited activity clickable there", async ({
  page,
  projectApi,
}) => {
  await openInteractivePage({ page, path: "/activity/activity" });
  const parent = page
    .getByRole("main")
    .getByRole("link", { name: "The neighbourhood", exact: true });
  await expect(parent).toHaveAttribute("href", `/project/${invitation}`);
  await parent.click();
  await expect(
    page.getByRole("link", { name: "Neighbourhood notebook" }),
  ).toHaveAttribute("href", "/activity/activity");
  expect(projectApi.requests.every(({ auth }) => auth === undefined)).toBe(
    true,
  );
});

test("a listed activity keeps its banner while loading credits and honors a newer removal", async ({
  page,
  projectApi,
}) => {
  // Keep the stream's initial activity refresh from overtaking the credits read.
  projectApi.holdStreamReady = true;
  projectApi.bannerImageUrl = "https://images.example.test/original.png";
  await page.route(projectApi.bannerImageUrl, (route) =>
    route.fulfill({
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP9sAAAAASUVORK5CYII=",
        "base64",
      ),
    }),
  );
  const credits = Promise.withResolvers<undefined>();
  await page.route(`**${firstPath}`, async (route) => {
    await credits.promise;
    await route.continue();
  });
  await mockSession({ page, session: { kind: "visitor" } });
  await openInteractivePage({ page, path: brandedActivity });
  const banner = page.locator(`img[src="${projectApi.bannerImageUrl}"]`);
  await expect(banner).toBeVisible();
  const refreshed = page.waitForResponse(`**${firstPath}`);
  projectApi.bannerImageUrl = undefined;
  credits.resolve(undefined);
  expect((await refreshed).ok()).toBe(true);
  await expect(banner).toHaveCount(0);
});

test("project and activity previews follow banner replacements without publishing invitation links", async ({
  request,
  projectApi,
}) => {
  projectApi.activityIndexed = false;
  for (const image of ["first", "replacement", undefined]) {
    projectApi.bannerImageUrl = image && `https://images.example.test/${image}`;
    const expected =
      projectApi.bannerImageUrl ??
      "https://www.agoracitizen.network/thumbnail_2_1.png";
    for (const path of [
      `/project/${invitation}`,
      `/project/${listedAddress}`,
      "/activity/activity",
      brandedActivity,
    ]) {
      const response = await request.get(path);
      expect(response.status()).toBe(200);
      const [head, body] = (await response.text()).split("</head>");
      expect(head).toContain(`property="og:image" content="${expected}"`);
      expect(head).toContain(`name="twitter:image" content="${expected}"`);
      if (image) expect(body).toContain(`src="${expected}"`);
      expect(head).not.toContain(invitation);
      if (path !== `/project/${listedAddress}`) {
        expect(head).toContain("noindex");
        expect(head).not.toContain('property="og:url"');
      }
    }
  }
});

test("public social previews use plain text and fit a wide banner into a large card", async ({
  request,
  projectApi,
  baseURL,
}) => {
  const media = new URL(bannerPath, baseURL);
  media.port = String(Number(media.port) + 1);
  projectApi.bannerImageUrl = media.href;
  projectApi.activityIndexed = true;
  projectApi.conversationType = "polis";
  for (const [path, title, description] of [
    [`/project/${listedAddress}`, "The neighbourhood", "Our square."],
    [brandedActivity, "Neighbourhood notebook", "Your observations."],
  ]) {
    const response = await request.get(path);
    const head = (await response.text()).split("</head>")[0];
    expect(head).toContain(`property="og:title" content="${title}"`);
    expect(head).toContain(`property="og:description" content="${description}`);
    const image = /property="og:image" content="([^"]+)"/.exec(head)?.[1];
    if (!image) throw new Error("Missing social image");
    const card = await request.get(new URL(image).pathname);
    expect(card.status()).toBe(200);
    const bytes = await card.body();
    expect(bytes.length).toBeLessThan(600_000);
    expect(await sharp(bytes).metadata()).toMatchObject({
      width: 1200,
      height: 630,
      format: "jpeg",
    });
    const pixel = await sharp(bytes)
      .extract({ left: 600, top: 300, width: 1, height: 1 })
      .raw()
      .toBuffer();
    expect(pixel[0]).toBeGreaterThan(220);
    expect(pixel[1]).toBeLessThan(70);
  }
});

test("a readable activity needs affirmative indexing policy to advertise its preferred URL", async ({
  request,
  projectApi,
}) => {
  for (const indexed of [true, false, undefined, "stalled"] as const) {
    projectApi.activityIndexed = indexed;
    const response = await request.get(`${brandedActivity}?opinion=private1`, {
      timeout: indexed === "stalled" ? 2500 : undefined,
    });
    expect(response.status()).toBe(200);
    const head = (await response.text()).split("</head>")[0];
    expect(head).not.toContain("private1");
    if (indexed === true) {
      expect(response.headers()["x-robots-tag"]).toBeUndefined();
      expect(head).toContain(
        `rel="canonical" href="https://www.agoracitizen.network${brandedActivity}"`,
      );
      expect(head).not.toContain("noindex");
    } else {
      expect(response.headers()["x-robots-tag"]).toContain("noindex");
      expect(head).toContain("noindex");
      expect(head).not.toMatch(/rel="canonical"|hreflang=|property="og:url"/);
    }
  }
});

test("legacy onboarding links return to the localized activity without resuming a stale challenge", async ({
  page,
  projectApi,
}) => {
  for (const [legacy, target] of [
    ["/activity/activity/onboarding", "/activity/activity"],
    [
      `/fr${brandedActivity}/onboarding/verify/email-code`,
      `/fr${brandedActivity}`,
    ],
  ]) {
    const response = await page.request.get(legacy, { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(new URL(response.headers().location, response.url()).href).toBe(
      new URL(target, response.url()).href,
    );
  }
  const malformed = await page.request.get(
    "/activity/activity%3Flogin%3D1/onboarding",
    { maxRedirects: 0 },
  );
  expect(malformed.status()).toBe(404);
  expect(projectApi.requests).toHaveLength(0);
});

test("linked activities keep their full accessible title and only link outside embeds with a public address", async ({
  page,
  projectApi,
}) => {
  const title = "Neighbourhood ideas for the coming year ".repeat(3).trim();
  projectApi.linkedConversation = {
    conversationType: "gathering",
    title,
    conversationSlugId: "ideas",
  };
  await page.setViewportSize({ width: 320, height: 700 });
  await openInteractivePage({ page, path: `/ar${brandedActivity}` });
  const card = page.getByRole("link", { name: title });
  await expect(card).toHaveAttribute(
    "href",
    `/ar/project/${listedAddress}/activity/ideas`,
  );
  await expect(
    card.getByRole("img", { name: ar.project_detail_gathering }),
  ).toBeVisible();
  await expect(
    card.getByText(ar.linked_conversation_project_label),
  ).toBeVisible();
  const text = card.getByText(title);
  expect(
    await text.evaluate(
      (node) =>
        node.scrollWidth > node.clientWidth &&
        getComputedStyle(node).textOverflow === "ellipsis",
    ),
  ).toBe(true);
  await expect(card).toBeInViewport({ ratio: 1 });

  await page.goto("/activity/activity/embed");
  await expect(page.getByText(title)).toBeVisible();
  await expect(card).toHaveCount(0);

  projectApi.linkedConversation = { conversationType: "polis", title };
  await openInteractivePage({ page, path: "/activity/activity" });
  await expect(page.getByText(title)).toBeVisible();
  await expect(card).toHaveCount(0);
});

test("a listed activity links back to its project, shares its branded URL, and rejects unrelated nested addresses", async ({
  page,
  context,
  projectApi,
}) => {
  await page.goto(brandedActivity);
  const heading = page.getByRole("heading", {
    name: "Neighbourhood notebook",
    exact: true,
  });
  await expect(heading).toBeVisible();
  await expect(
    page
      .getByRole("main")
      .getByRole("link", { name: "The neighbourhood", exact: true }),
  ).toHaveAttribute("href", `/project/${listedAddress}`);

  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page
    .getByRole("button", { name: en.project_detail_share, exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: en.project_workspace_copy_link, exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(new URL(brandedActivity, page.url()).href);

  for (const address of ["unrelated-project", invitation]) {
    const response = await page.goto(`/project/${address}/activity/activity`);
    expect(response?.status()).toBe(404);
    await expect(heading).toHaveCount(0);
  }
  expect(projectApi.requests.every(({ auth }) => auth === undefined)).toBe(
    true,
  );
});

test("retired branded URLs return 404 and unlisted projects stay out of search", async ({
  page,
  projectApi,
}) => {
  const retired = `/fr/project/${formerAddress}/activity/activity?tab=analysis`;
  expect((await page.goto(retired))?.status()).toBe(404);
  await expect(page).toHaveURL(retired);
  const response = await page.goto(`/fr/project/${invitation}`);
  const token = invitation.slice(2);
  expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
  expect((await response?.text())?.split("</head>", 1)[0]).not.toContain(token);
  await expect(page.locator("meta[name=robots]")).toHaveAttribute(
    "content",
    /noindex/,
  );
  await expect(
    page.locator(`head link[href*="${token}"], head meta[content*="${token}"]`),
  ).toHaveCount(0);
  const missing = await page.request.get(`/fr/project/${invitation}/mistyped`);
  expect(missing.status()).toBe(404);
  expect(missing.headers()["referrer-policy"]).toBe("no-referrer");
  expect((await missing.text()).split("</head>", 1)[0]).not.toContain(token);
  expect(projectApi.requests.every(({ auth }) => auth === undefined)).toBe(
    true,
  );
});

projectTest(
  "an invitation opened during session discovery belongs only to the initial guest",
  async ({ page, projectApi }) => {
    projectApi.allowSignedRead = true;
    const release = Promise.withResolvers<undefined>();
    const sessionPath = "**/api/v1/auth/session";
    let userId = "09c2a7e3-aa70-49fd-bec1-74ab970850b9";
    await page.route(sessionPath, async (route) => {
      await release.promise;
      await route.fulfill({
        json: { kind: "guest", userId } satisfies PostApiV1AuthSessionResponse,
      });
    });
    const main = page.getByRole("main");
    const parentName = "The neighbourhood";
    try {
      await page.goto(`/project/${invitation}`);
      await expect(
        main.getByRole("heading", { name: parentName }),
      ).toBeVisible();
      await expect(
        main.getByRole("button", { name: "Load more" }),
      ).toBeEnabled();
      await openLink({ page, href: "/activity/activity" });
      await expect(
        main.getByRole("heading", { name: "Neighbourhood notebook" }),
      ).toBeVisible();
      await expect(
        main.getByRole("link", { name: parentName }),
      ).toHaveAttribute("href", `/project/${invitation}`);
    } finally {
      release.resolve(undefined);
    }
    await expect(main.getByRole("link", { name: parentName })).toHaveJSProperty(
      "href",
      new URL(`/project/${invitation}`, page.url()).href,
    );
    expect(
      await page.evaluate(() => JSON.stringify(history.state)),
    ).not.toContain(invitation);
    await main.getByRole("link", { name: parentName }).click();
    await expect(main.getByRole("heading", { name: parentName })).toBeVisible();
    // The account changes while the overview is still on screen.
    await page.clock.install();
    await page.clock.fastForward(31_000);
    userId = "858c19ba-e150-48cc-8f07-55a4f23d4a0a";
    const refreshed = page.waitForResponse(sessionPath);
    await page.evaluate(() =>
      window.dispatchEvent(new Event("visibilitychange")),
    );
    await refreshed;
    await openLink({ page, href: "/history" });
    await main.getByRole("tab", { name: /Projects/ }).click();
    await expect(main.getByRole("link", { name: parentName })).toHaveCount(0);

    await openLink({ page, href: `/project/${invitation}` });
    await expect(main.getByRole("heading", { name: parentName })).toBeVisible();
    await openLink({ page, href: "/activity/activity" });
    await expect(main.getByRole("link", { name: parentName })).toHaveJSProperty(
      "href",
      new URL(`/project/${invitation}`, page.url()).href,
    );
    expect(
      projectApi.requests.some(({ auth }) => typeof auth === "string"),
    ).toBe(true);
  },
);

projectTest(
  "a failed document read recovers on reconnect and a stale Back keeps the last page during an outage",
  async ({ page, context, projectApi }) => {
    projectApi.overviewFails = true;
    const document = await page.goto(`/project/${listedAddress}`);
    expect(await document?.text()).toContain(en.project_load_error);
    const main = page.getByRole("main");
    const retry = main.getByRole("button", {
      name: en.project_create_retry,
      exact: true,
    });
    await expect(
      main.getByRole("button", { name: en.auth_retry, exact: true }),
    ).toBeEnabled();
    expect(projectApi.requests.map(({ fromBrowser }) => fromBrowser)).toEqual([
      false,
      false,
    ]);

    await context.setOffline(true);
    projectApi.overviewFails = false;
    await context.setOffline(false);
    const activity = page.getByRole("link", { name: "Neighbourhood notebook" });
    await expect(activity).toBeVisible();
    await activity.click();
    await expect(page).toHaveURL(brandedActivity);
    await page.clock.setFixedTime(new Date(Date.now() + 35_000));
    projectApi.overviewFails = true;
    const before = projectApi.requests.length;
    await page.goBack();
    await expect(activity).toBeVisible();
    await expect(retry).toBeEnabled();
    await expect(activity).toBeFocused();
    expect(projectApi.requests.length - before).toBe(2);

    await context.setOffline(true);
    const disconnectedRead = page.waitForEvent("requestfailed", {
      predicate: (request) => request.url().endsWith(firstPath),
    });
    await retry.click();
    await disconnectedRead;
    await expect(retry).toBeEnabled();
    await expect(activity).toBeVisible();
    projectApi.overviewFails = false;
    await context.setOffline(false);
    await expect(retry).toHaveCount(0);
    await expect(activity).toBeVisible();
  },
);

projectTest(
  "a cold client navigation keeps the shell usable while the overview is pending",
  async ({ page, projectApi }) => {
    await page.goto("/activity/activity");
    await expect(
      page
        .getByRole("main")
        .getByRole("button", { name: "Share", exact: true }),
    ).toBeEnabled();
    const release = Promise.withResolvers<undefined>();
    await page.route(`**${firstPath}`, async (route) => {
      await release.promise;
      await route.continue();
    });
    try {
      await openLink({ page, href: `/project/${listedAddress}` });
      await expect(page.getByRole("main").getByRole("status")).toContainText(
        "Loading",
      );
      await expect(
        page.getByRole("banner").getByRole("button", { name: /language/i }),
      ).toBeEnabled();
    } finally {
      release.resolve(undefined);
    }
    await expect(
      page.getByRole("heading", { name: "The neighbourhood" }),
    ).toBeVisible();
    expect(projectApi.requests.map(({ fromBrowser }) => fromBrowser)).toEqual([
      true,
    ]);
  },
);
