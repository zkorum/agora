import { randomBytes, randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { httpErrors } from "@fastify/sensible";
import swagger from "@fastify/swagger";
import { and, eq, sql } from "drizzle-orm";
import { pushTestSchema } from "./pushTestSchema.js";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import Fastify from "fastify";
import {
    serializerCompiler,
    validatorCompiler,
    jsonSchemaTransform,
} from "fastify-type-provider-zod";
import { Pool } from "pg";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import * as schema from "../src/shared-backend/schema.js";
import { Dto } from "../src/shared/types/dto.js";
import { createConversationDraftService } from "../src/service/conversationDraft.js";
import { conversationDraftRoutes } from "../src/controller/conversationDraft.js";
import { createConversationWriteService } from "../src/service/conversationWrite.js";
import { readComparisonBallot } from "../src/service/comparisonBallot.js";
import { loadQvSession } from "../src/service/qvResponses.js";
import { readPublishedPreviewContext } from "../src/service/publishedParticipationSettings.js";
import type { RankingItemDisplayPreferences } from "../src/service/rankingItemDisplay.js";
import { closeConversation, openConversation } from "../src/service/post.js";
import { readPublishedQvSetup, resolveManagementConversation } from "../src/service/managementLinks.js";
import { insertGatheringResponse, insertInitialGatheringResponses } from "../src/service/gatheringPersistence.js";
import {
    getSurveyConfigForConversation,
    setSurveyConfigForConversation,
} from "../src/service/survey.js";
import {
    getOrCreateDefaultProjectForOrganization,
    getOrCreatePersonalOrganization,
    setOrganizationMembershipRole,
} from "../src/service/projectAccess.js";
import { RealtimeSSEManager } from "../src/service/realtimeSSE.js";
import { createVoteBufferMock } from "./fixtures/voteBuffer.js";
import { createGatheringToPolisWorker } from "../src/gathering-to-polis-worker/worker.js";
import { expireGenerationWork } from "../src/gathering-to-polis-worker/lease.js";
import type { GatheringToPolisLogEvent } from "../src/shared-backend/logPrivacy.js";
import type { SupportedSpokenLanguageCodes } from "../src/shared/languages.js";
import { buildConverseInput } from "../src/gathering-to-polis-worker/converseInput.js";
import { createSimulatedProvider } from "../src/gathering-to-polis-worker/simulator.js";
import {
    GenerationError,
    type GenerationProvider,
} from "../src/gathering-to-polis-worker/protocol.js";
import { createTestPostgres } from "./testPostgres.js";
import {
    aiLimit,
    readAiUsage,
    releaseAiHold,
    reserveAi,
    settleAi,
    type AiDispatch,
} from "../src/service/aiBudget.js";
import { aiPrice } from "../src/service/aiPricing.js";

describe("project conversation drafts", () => {
    const pg = createTestPostgres("conversation_draft_test");
    let client: postgres.Sql;
    let db: PostgresJsDatabase;
    const server = Fastify();
    let conversationWrite: ReturnType<typeof createConversationWriteService>;
    const realtime = new RealtimeSSEManager();
    const publicationVoteBuffer = createVoteBufferMock();
    const broadcast = vi.spyOn(realtime, "broadcastToAllExcept");

    beforeAll(async () => {
        const { client: sqlClient, connection } = await pg.start({
            onnotice: () => undefined,
        });
        client = sqlClient;
        db = drizzle({ client });
        const pool = new Pool(connection);
        try {
            await pushTestSchema(drizzlePg({ client: pool }));
        } finally {
            await pool.end();
        }
        conversationWrite = createConversationWriteService({
            db,
            googleCloudCredentials: undefined,
            valkeyRef: { current: undefined },
            realtimeSSEManager: realtime,
            voteBuffer: publicationVoteBuffer,
            assertComparisonGitHubAllowed: () => undefined,
            enqueueTranslationWork: () => Promise.resolve(),
        });
        server.setValidatorCompiler(validatorCompiler);
        server.setSerializerCompiler(serializerCompiler);
        await server.register(swagger, {
            openapi: { info: { title: "Draft test", version: "1" } },
            transform: jsonSchemaTransform,
        });
        server.register(conversationDraftRoutes, {
            prefix: "/api/v1/conversation/draft",
            service: createConversationDraftService({
                db,
                createConversation: conversationWrite.create,
            }),
            auth: {
                requireAuthenticatedUserId(request) {
                    const id = request.headers["x-test-user"];
                    if (typeof id !== "string") throw httpErrors.unauthorized();
                    return Promise.resolve(id);
                },
            },
            baseImageServiceUrl: "https://images.example.com",
            mediaOrigin: "https://api.example.com",
        });
        await server.ready();
        expect(server.swagger()).toHaveProperty([
            "paths",
            "/api/v1/conversation/draft/publish",
        ]);
    }, 120_000);

    afterAll(async () => {
        try {
            await server.close();
        } finally {
            await pg.stop();
        }
    });

    async function createUser() {
        const id = randomUUID();
        await db
            .insert(schema.userTable)
            .values({ id, username: id.slice(0, 20) });
        return id;
    }

    async function addResponses({ slug, values }: { slug: string; values: string[][] }) {
        const fields = await db.select({
            fieldId: schema.gatheringFieldTable.id,
            conversationId: schema.conversationTable.id,
            configId: schema.gatheringFieldTable.configId,
        }).from(schema.conversationTable)
          .innerJoin(schema.gatheringFieldTable, eq(schema.gatheringFieldTable.configId, schema.conversationTable.gatheringConfigId))
          .where(eq(schema.conversationTable.slugId, slug))
          .orderBy(schema.gatheringFieldTable.position);
        const { conversationId, configId } = fields[0];
        const authors = values.map(() => randomUUID());
        await db.insert(schema.userTable).values(authors.map(id => ({ id, username: id.slice(0, 20) })));
        await db.transaction(tx => insertInitialGatheringResponses({
            tx, conversationId, configId,
            responses: values.map((row, i) => ({
                authorId: authors[i],
                answers: fields.map(({ fieldId }, j) => ({ fieldId, value: row[j] })),
                source: undefined,
            })),
        }));
        return authors;
    }

    async function createManager(organizationId: number) {
        const userId = await createUser();
        await setOrganizationMembershipRole({ db, userId, organizationId, role: "manager" });
        return userId;
    }

    async function project() {
        const userId = await createUser();
        const { organizationId } = await getOrCreatePersonalOrganization({
            db,
            userId,
            autoProvisionedDefaultLanguage: "en",
        });
        const { projectId, projectSlug } = await getOrCreateDefaultProjectForOrganization({
            db,
            organizationId,
        });
        const [{ projectSlugId }] = await db
            .select({ projectSlugId: schema.projectTable.slugId })
            .from(schema.projectTable)
            .where(eq(schema.projectTable.id, projectId));
        async function createDraft(conversationType: "prioritizing" | "polis" | "gathering") {
            const response = await post({
                action: "create",
                userId,
                payload: { projectSlug, conversationType },
            });
            return Dto.conversationDraft.parse(response.json());
        }
        return { userId, organizationId, projectId, projectSlug, projectSlugId, createDraft };
    }

    type QvAction = "create" | "save" | "resolve" | "publish" | "duplicate" | "discard";

    function post({
        action,
        payload,
        userId,
        language,
    }: {
        action:
            | "create"
            | "mapping/create"
            | "mapping/duplicate"
            | "mapping/save"
            | "mapping/resolve"
            | "mapping/preview"
            | "mapping/publish"
            | "comparisons/create"
            | "comparisons/resolve"
            | "comparisons/save"
            | "comparisons/publish"
            | "comparisons/discard"
            | "comparisons/duplicate"
            | `qv/${QvAction}`
            | "gathering/create"
            | "gathering/save"
            | "gathering/resolve"
            | "gathering/publish"
            | "linked/create"
            | "linked/sources"
            | "linked/mapping-catalogue"
            | "linked/review"
            | "linked/save"
            | "duplicate"
            | "list"
            | "get"
            | "save"
            | "save/outcome"
            | "settings/save"
            | "discard"
            | "publish"
            | "list-linked-conversations"
            | "set-linked-conversation"
            | "list-linked-mapping-opinions"
            | "list-linked-gathering-responses";
        payload: object;
        userId?: string;
        language?: string;
    }) {
        return server.inject({
            method: "POST",
            url: `/api/v1/conversation/draft/${action}`,
            headers: {
                ...(userId === undefined ? {} : { "x-test-user": userId }),
                ...(language && { "accept-language": language }),
                "content-type": "application/json",
            },
            payload: JSON.stringify(payload),
        });
    }

    it("previews the saved banner with language-specific artwork even without a text translation", async () => {
        const { userId, projectId, projectSlugId } = await project();
        const draftSlugId = randomBytes(5).toString("base64url");
        await post({
            action: "comparisons/create",
            userId,
            payload: { projectSlugId, draftSlugId, conversationTitle: "Ideas" },
        });
        const slugId = randomBytes(16).toString("base64url");
        const [image] = await db
            .insert(schema.mediaAssetTable)
            .values({
                slugId,
                projectId,
                uploadedByUserId: userId,
                expiresAt: new Date(Date.now() + 60_000),
                readyAt: new Date(),
                attachedAt: new Date(),
            })
            .returning({ id: schema.mediaAssetTable.id });
        const [content] = await db
            .update(schema.projectContentTable)
            .set({ bannerMediaAssetId: image.id })
            .where(eq(schema.projectContentTable.projectId, projectId))
            .returning({ id: schema.projectContentTable.id });
        await db.insert(schema.projectContentBannerLocalizationTable).values({
            projectContentId: content.id,
            languageCode: "fr",
            bannerPath: "/fr.jpg",
        });

        async function preview(language: string) {
            const response = await post({
                action: "comparisons/resolve",
                userId,
                language,
                payload: { draftSlugId },
            });
            return Dto.resolveComparisonDraftResponse.parse(response.json());
        }
        expect(await preview("en")).toMatchObject({
            project: {
                bannerImageUrl: `https://api.example.com/api/v1/media/images/${slugId}`,
            },
        });
        expect(await preview("fr")).toMatchObject({
            project: { bannerImageUrl: "https://images.example.com/fr.jpg" },
        });
    });

    it("keeps a follow-up attached to the exact source draft until that source starts", async () => {
        const { userId, projectSlugId, organizationId } = await project();
        const colleague = await createManager(organizationId);
        const source = { draftSlugId: randomBytes(5).toString("base64url") };
        const target = { draftSlugId: randomBytes(5).toString("base64url") };
        expect((await post({
            action: "gathering/create", userId, payload: {
                projectSlugId, ...source, conversationTitle: "Source",
                responseFormat: [{ fieldId: randomUUID(), label: "Idea", required: true, characterLimit: 80 }],
            },
        })).statusCode).toBe(200);
        expect((await post({
            action: "linked/create", userId, payload: {
                projectSlugId, ...target, method: "polis", conversationTitle: "Follow-up",
                source: { kind: "draft", ...source },
            },
        })).statusCode).toBe(200);

        async function followUpSource() {
            const response = await post({
                action: "linked/sources", userId: colleague, payload: { projectSlugId },
            });
            const { sources } = Dto.linkedSourceCatalog.parse(response.json());
            return sources.find((row) => row.status === "draft" && row.slugId === target.draftSlugId)?.source;
        }
        expect(await followUpSource()).toEqual({ kind: "draft", ...source });
        const review = async () => Dto.readLinkedDraftReviewResponse.parse((await post({
            action: "linked/review", userId: colleague, payload: target,
        })).json());
        expect((await review()).review).toEqual({
            kind: "planned", sourceType: "gathering", sourceDraftSlugId: source.draftSlugId,
            sourceTitle: "Source", unavailable: false,
        });
        const publishTarget = (expectedRevision = 0) => post({ action: "mapping/publish", userId: colleague, payload: {...target, expectedRevision} });
        expect((await publishTarget()).statusCode).toBe(409);

        const publishedSource = Dto.publishConversationDraftResponse.parse((await post({
            action: "gathering/publish", userId, payload: {...source, expectedRevision: 0},
        })).json());
        if (!publishedSource.success) throw new Error("Source publication failed");
        expect(await followUpSource()).toEqual({
            kind: "published", conversationSlugId: publishedSource.conversationSlugId,
        });
        const { revision, review: started } = await review();
        expect(started).toMatchObject({
            kind: "planned", sourceDraftSlugId: source.draftSlugId,
            sourceConversationSlugId: publishedSource.conversationSlugId,
        });
        expect((await publishTarget()).statusCode).toBe(409);
        expect((await post({
            action: "linked/save", userId: colleague, payload: {
                ...target, expectedRevision: revision,
                change: { kind: "selection", selection: {
                    sourceType: "gathering", sourceConversationSlugId: publishedSource.conversationSlugId,
                    selectedResponses: [], closeSourceOnPublish: false,
                } },
            },
        })).statusCode).toBe(200);
        expect((await review()).review).toMatchObject({ canCloseSource: true });
        const sourceSlugId = publishedSource.conversationSlugId;
        const publishWithClosure = (closeSourceConversationSlugId: string) =>
            post({ action: "mapping/publish", userId: colleague, payload: {
                ...target, expectedRevision: revision + 1, closeSourceConversationSlugId,
            } });
        expect((await publishWithClosure("wrong01")).statusCode).toBe(409);
        const published = Dto.publishConversationDraftResponse.parse((await publishWithClosure(sourceSlugId)).json());
        if (!published.success) throw new Error("Follow-up publication failed");
        const conversationSlugId = published.conversationSlugId;
        const resolve = () => resolveManagementConversation({ db, userId, conversationSlugId, section: "setup" });
        const sourceClosed = async () => (await db.select({closed: schema.conversationTable.isClosed})
            .from(schema.conversationTable).where(eq(schema.conversationTable.slugId, sourceSlugId)))[0].closed;
        expect(await sourceClosed()).toBe(true);
        expect(await resolve()).not.toHaveProperty("closableSource");
        await openConversation({ db, conversationSlugId: sourceSlugId, valkey: undefined });
        expect(await resolve()).toMatchObject({
            closableSource: { id: sourceSlugId, title: "Source", conversationType: "gathering" },
        });
        const save = (closeSourceConversationSlugId?: string) =>
            conversationWrite.savePublishedActivity({
                userId,
                request: {
                    method: "polis", conversationSlugId, saveId: randomUUID(), closeSourceConversationSlugId,
                    setup: {
                        votingPresentation: closeSourceConversationSlugId
                            ? { expected: "one_at_a_time", value: "list" }
                            : { expected: "list", value: "one_at_a_time" },
                    },
                },
            });
        await save();
        expect(await sourceClosed()).toBe(false);
        await expect(save("wrong01")).rejects.toMatchObject({statusCode: 409});
        expect(await sourceClosed()).toBe(false);
        await save(sourceSlugId);
        expect(await sourceClosed()).toBe(true);
    });

    it("checks inherited partial email reach on bookmark publication without invalidating the draft", async () => {
        const { userId, projectSlugId, projectId } = await project();
        await db.insert(schema.projectContactTable).values({projectId, email: "public@example.org"});
        await db.update(schema.projectTable)
            .set({ conversationEmailUpdateDefaultEnabled: true, participationMode: "guest" })
            .where(eq(schema.projectTable.id, projectId));
        const bookmark = { draftSlugId: randomBytes(5).toString("base64url") };
        await post({action: "mapping/create", userId, payload: {
            ...bookmark, projectSlugId, conversationTitle: "New activity",
        }});
        const publish = (expectedRevision: number) =>
            post({action: "mapping/publish", userId, payload: {...bookmark, expectedRevision}});
        expect((await publish(0)).json()).toMatchObject({
            success: false, failure: {target: "draft", fields: ["conversationEmailUpdateEnabledOverride"]},
        });
        const saved = await post({ action: "settings/save", userId, payload: {
            ...bookmark, saveId: randomUUID(), expectedRevision: 0,
            settings: {participation: {
                participationModeSettingsSource: "conversation_override", participationMode: "email_verification",
            }},
        }});
        expect(saved.statusCode, saved.body).toBe(200);
        expect((await publish(1)).json()).toMatchObject({success: true});
    });

    it("lets an editor replace a lost amendment source with a standalone response format", async () => {
        const { userId, projectSlugId } = await project();
        const source = { draftSlugId: randomBytes(5).toString("base64url") };
        const target = { draftSlugId: randomBytes(5).toString("base64url") };
        const field = { fieldId: randomUUID(), label: "Idea", required: true, characterLimit: 80 };
        await post({
            action: "gathering/create", userId,
            payload: { ...source, projectSlugId, conversationTitle: "Ideas", responseFormat: [field] },
        });
        const published = Dto.publishConversationDraftResponse.parse((await post({
            action: "gathering/publish", userId, payload: { ...source, expectedRevision: 0 },
        })).json());
        if (!published.success) throw new Error("Source publication failed");
        const created = await post({
            action: "linked/create", userId, payload: {
                projectSlugId, ...target, conversationTitle: "Review", method: "gathering",
                source: { kind: "published", selection: {
                    sourceType: "gathering", sourceConversationSlugId: published.conversationSlugId,
                    closeSourceOnPublish: false,
                } },
            },
        });
        expect(created.statusCode, created.body).toBe(200);
        await db.update(schema.conversationTable).set({ currentContentId: null })
            .where(eq(schema.conversationTable.slugId, published.conversationSlugId));
        const resolve = async () => (await post({action: "gathering/resolve", userId, payload: target})).json();
        const broken = await resolve();
        expect(broken).toMatchObject({kind: "draft", draft: {change: {responseFormat: []}}});
        expect(broken).not.toHaveProperty("amendmentSource");
        const standaloneFormat = [{ ...field, fieldId: randomUUID(), label: "Replacement" }];
        const unlink = await post({ action: "linked/save", userId, payload: {
            ...target, expectedRevision: broken.draft.revision,
            change: {kind: "selection", selection: null, standaloneFormat},
        }});
        expect(unlink.statusCode, unlink.body).toBe(200);
        expect(await resolve()).toMatchObject({ draft: {change: {
            responseFormat: standaloneFormat, communityResultsVisibility: "while_closed",
        }}});
    });

    it("commits the Gathering response format without replacing other fields", async () => {
        const { userId, projectSlugId, organizationId } = await project();
        const collaborator = await createManager(organizationId);
        const first = { fieldId: randomUUID(), label: "First question", required: true, characterLimit: 80 };
        const second = { ...first, fieldId: randomUUID(), label: "Second question" };
        const bookmark = { draftSlugId: randomBytes(5).toString("base64url") };
        expect((await post({
            action: "gathering/create", userId,
            payload: { projectSlugId, ...bookmark, conversationTitle: "Original", responseFormat: [first] },
        })).statusCode).toBe(200);
        const save = ({ actor, ...edit }: Omit<z.infer<typeof Dto.saveGatheringDraftRequest>, "draftSlugId" | "saveId"> & { actor: string }) =>
            post({ action: "gathering/save", userId: actor, payload: { ...bookmark, saveId: randomUUID(), ...edit } });
        const firstSetup = { responseFormat: [first] };
        const secondSetup = { responseFormat: [second] };
        expect((await save({ actor: userId, expectedRevision: 0, change: { responseSetup: firstSetup } })).statusCode).toBe(200);
        expect((await save({
            actor: collaborator, expectedRevision: 1,
            change: { conversationTitle: "Renamed", responseVisibility: "facilitators" },
            settings: { isIndexed: false },
        })).statusCode).toBe(200);
        expect((await save({ actor: userId, expectedRevision: 1, change: { responseSetup: secondSetup } })).statusCode).toBe(409);
        expect((await save({ actor: userId, expectedRevision: 2, change: { responseSetup: secondSetup } })).json()).toMatchObject({
            revision: 3,
            change: { ...secondSetup, conversationTitle: "Renamed", responseVisibility: "facilitators" },
        });
        expect((await save({
            actor: collaborator, expectedRevision: 3, settings: { isIndexed: true },
            change: {
                conversationTitle: "Do not save",
                allowNewResponses: false,
            },
        })).statusCode).toBe(400);
        const participation = { participationModeSettingsSource: "project_inherited" } as const;
        for (const edit of [
            { change: { conversationBody: "&".repeat(5000) } },
            { change: { participation }, settings: { participation } },
            { change: { preModerationEnabledOverride: null }, settings: { preModerationEnabledOverride: true } },
        ] as const) {
            expect((await save({ actor: userId, expectedRevision: 3, ...edit })).statusCode).toBe(400);
        }
        expect((await post({ action: "gathering/resolve", userId, payload: bookmark })).json()).toMatchObject({
            kind: "draft",
            settings: { isIndexed: false },
            draft: { revision: 3, change: { ...secondSetup, conversationTitle: "Renamed" } },
        });
    });

    it.each(["gathering", "mapping"] as const)(
        "respects a planned %s source when switching from QV to Pairwise",
        async (source) => {
            const { userId, projectSlugId } = await project();
            const sourceDraftSlugId = randomBytes(5).toString("base64url");
            const draftSlugId = randomBytes(5).toString("base64url");
            const created = await post({
                action: `${source}/create`,
                userId,
                payload: {
                    projectSlugId,
                    draftSlugId: sourceDraftSlugId,
                    conversationTitle: "Source",
                    ...(source === "gathering" && {
                        responseFormat: [
                            { fieldId: randomUUID(), label: "Idea", required: true, characterLimit: 80 },
                        ],
                    }),
                },
            });
            expect(created.statusCode).toBe(200);
            const linked = await post({
                action: "linked/create",
                userId,
                payload: {
                    projectSlugId,
                    draftSlugId,
                    method: "qv",
                    conversationTitle: "Follow-up",
                    source: { kind: "draft", draftSlugId: sourceDraftSlugId },
                },
            });
            expect(linked.statusCode).toBe(200);
            const switchToPairwise = (allowParticipantStatements: boolean) =>
                post({
                    action: "comparisons/save",
                    userId,
                    payload: {
                        draftSlugId,
                        expectedRevision: 0,
                        saveId: randomUUID(),
                        change: { switchTo: "pairwise", allowParticipantStatements },
                    },
                });
            if (source === "gathering")
                expect((await switchToPairwise(true)).statusCode).toBe(400);
            const saved = await switchToPairwise(source === "mapping");
            expect(saved.json()).toMatchObject({
                revision: 1,
                change: {
                    comparisonMethod: "pairwise",
                    allowParticipantStatements: source === "mapping",
                },
            });
            const review = await post({ action: "linked/review", userId, payload: { draftSlugId } });
            expect(review.json()).toMatchObject({
                review: { kind: "planned", sourceDraftSlugId },
            });
        },
    );

    it("switches a single Prioritizing draft across methods without replacing its items or settings", async () => {
        const { userId, projectSlugId } = await project();
        const draftSlugId = randomBytes(5).toString("base64url");
        const conversationTitle = "Street improvements";
        const draftSeedItemSlugId = randomBytes(16).toString("base64url");
        const content = "<p>More crossings</p>";
        await post({
            action: "comparisons/create",
            userId,
            payload: { draftSlugId, projectSlugId, conversationTitle },
        });
        const first = await post({
            action: "comparisons/save",
            userId,
            payload: {
                draftSlugId,
                saveId: randomUUID(),
                expectedRevision: 0,
                change: {
                    comparisonMethod: "bws",
                    allowParticipantStatements: true,
                    items: [{ kind: "save", draftSeedItemSlugId, content }],
                },
                settings: { isIndexed: false },
            },
        });
        expect(first.statusCode).toBe(200);
        const switchRequest = {
            draftSlugId,
            expectedRevision: 1,
            saveId: randomUUID(),
            change: { switchTo: "qv", allowOpposition: false },
        };
        const qv = await post({
            action: "qv/save",
            userId,
            payload: switchRequest,
        });
        expect(qv.json()).toMatchObject({
            draftSlugId,
            revision: 2,
            draftSeedItemSlugIds: [draftSeedItemSlugId],
            change: {
                conversationTitle,
                seedItems: [content],
                allowOpposition: false,
            },
        });
        expect(
            (
                await post({
                    action: "comparisons/save",
                    userId,
                    payload: {
                        draftSlugId,
                        expectedRevision: 1,
                        saveId: randomUUID(),
                        change: { switchTo: "pairwise" },
                    },
                })
            ).statusCode,
        ).toBe(409);
        expect(
            (
                await post({
                    action: "comparisons/save",
                    userId,
                    payload: {
                        draftSlugId,
                        expectedRevision: 2,
                        saveId: randomUUID(),
                        change: { switchTo: "pairwise" },
                    },
                })
            ).statusCode,
        ).toBe(200);
        const resolved = await post({
            action: "comparisons/resolve",
            userId,
            payload: { draftSlugId },
        });
        expect(resolved.json()).toMatchObject({
            settings: { isIndexed: false },
            draft: {
                draftSlugId,
                revision: 3,
                draftSeedItemSlugIds: [draftSeedItemSlugId],
                change: {
                    conversationTitle,
                    comparisonMethod: "pairwise",
                    seedItems: [content],
                },
            },
        });
    });

    it.each(["pairwise", "qv"] as const)(
        "rejects a stale %s edit after removal and preserves unrelated changes",
        async (method) => {
            const { userId, projectSlugId, organizationId } = await project();
            const collaborator = await createManager(organizationId);
            const route = method === "qv" ? "qv" : "comparisons";
            const draftSlugId = randomBytes(5).toString("base64url");
            const first = randomBytes(16).toString("base64url");
            const second = randomBytes(16).toString("base64url");
            const item = (draftSeedItemSlugId: string, content: string) => ({
                kind: "save" as const, draftSeedItemSlugId, content,
            });
            expect((await post({
                action: `${route}/create`, userId,
                payload: { projectSlugId, draftSlugId, conversationTitle: "Original" },
            })).statusCode).toBe(200);
            const save = ({ actor, ...edit }: Omit<z.infer<typeof Dto.saveComparisonDraftRequest>, "draftSlugId" | "saveId"> & { actor: string }) =>
                post({ action: `${route}/save`, userId: actor, payload: { draftSlugId, saveId: randomUUID(), ...edit } });
            expect((await save({
                actor: userId, expectedRevision: 0,
                change: {
                    ...(method === "qv" ? {} : { comparisonMethod: method }),
                    items: [item(first, "<p>First</p>"), item(second, "<p>Second</p>")],
                },
            })).statusCode).toBe(200);
            const removal = { items: [{ kind: "remove" as const, draftSeedItemSlugId: first }] };
            const updatedSecond = "<p>Changed second</p>";
            expect((await save({
                actor: collaborator, expectedRevision: 1,
                change: { conversationTitle: "Renamed", items: [item(second, updatedSecond)] },
                settings: { isIndexed: false },
            })).statusCode).toBe(200);
            expect((await save({ actor: collaborator, expectedRevision: 2, change: removal })).json()).toMatchObject({
                draftSeedItemSlugIds: [second], change: { seedItems: [updatedSecond] },
            });
            expect((await save({
                actor: userId, expectedRevision: 2,
                change: { items: [item(first, "<p>Stale edit</p>")] },
                settings: { isIndexed: true },
            })).statusCode).toBe(409);
            expect((await save({
                actor: userId, expectedRevision: 3,
                change: {
                    conversationTitle: "Do not save",
                    ...(method === "qv" ? {} : { preModerationEnabledOverride: null }),
                },
                settings: { preModerationEnabledOverride: true },
            })).statusCode).toBe(400);
            expect((await post({ action: `${route}/resolve`, userId, payload: { draftSlugId } })).json()).toMatchObject({
                settings: { isIndexed: false },
                draft: {
                    revision: 3,
                    draftSeedItemSlugIds: [second],
                    change: { conversationTitle: "Renamed", seedItems: [updatedSecond] },
                },
            });
        },
    );

    it.each(["pairwise", "bws"] as const)(
        "reopens, publishes and duplicates %s at the saved bookmark",
        async (comparisonMethod) => {
            const { userId, projectSlugId, organizationId } = await project();
            const collaborator = await createManager(organizationId);
            const outsider = await createUser();
            const draftSlugId = randomBytes(5).toString("base64url");
            const resolve = async (viewer: string) => {
                const response = await post({
                    action: "comparisons/resolve",
                    userId: viewer,
                    payload: { draftSlugId },
                });
                return Dto.resolveComparisonDraftResponse.parse(response.json());
            };
            const conversationTitle = `${comparisonMethod} options`;
            const result = await post({
                action: "comparisons/create",
                userId,
                payload: {
                    draftSlugId,
                    projectSlugId,
                    conversationTitle,
                },
            });
            expect(result.json()).toEqual({ draftSlugId });
            const withoutDescription = {
                conversationTitle,
                comparisonMethod,
                allowParticipantStatements: comparisonMethod === "bws",
                seedItems: [
                    `<p>${comparisonMethod}: première proposition</p>`,
                    `<p>${comparisonMethod}: deuxième proposition</p>`,
                ],
            };
            const change = { ...withoutDescription, conversationBody: "<p>Décrivez votre préférence</p>" };
            const save = await post({
                action: "comparisons/save",
                userId,
                payload: { draftSlugId, saveId: randomUUID(), expectedRevision: 0, change: {
                    conversationTitle, conversationBody: change.conversationBody,
                    comparisonMethod, allowParticipantStatements: change.allowParticipantStatements,
                    items: change.seedItems.map((content) => ({
                        kind: "save", draftSeedItemSlugId: randomBytes(16).toString("base64url"), content,
                    })),
                } },
            });
            expect(save.statusCode).toBe(200);
            expect(save.json()).toMatchObject({ revision: 1, change });
            expect(await resolve(collaborator)).toMatchObject({
                kind: "draft",
                draft: { draftSlugId, revision: 1, change },
            });
            const clearDescription = await post({
                action: "comparisons/save",
                userId: collaborator,
                payload: {
                    draftSlugId,
                    saveId: randomUUID(),
                    expectedRevision: 1,
                    change: { conversationBody: null },
                },
            });
            expect(clearDescription.statusCode).toBe(200);
            const afterClear = await resolve(userId);
            if (afterClear.kind !== "draft") throw new Error("Missing comparison draft");
            expect(afterClear.draft.change).toEqual({...withoutDescription, communityResultsVisibility: "everyone"});
            const [legacyBookmark] = await db
                .select({ draftId: schema.conversationDraftTable.id })
                .from(schema.conversationDraftTable)
                .where(eq(schema.conversationDraftTable.slugId, draftSlugId));
            const legacyRead = await post({
                action: "get",
                userId: collaborator,
                payload: legacyBookmark,
            });
            expect(legacyRead.json()).toMatchObject({
                revision: 2,
                content: {
                    conversationTitle,
                    comparisonMethod,
                    seedOpinionList: change.seedItems,
                    allowParticipantStatements: change.allowParticipantStatements,
                },
            });
            expect(await resolve(outsider)).toEqual({ kind: "unavailable" });

            async function copy(source: z.infer<typeof Dto.duplicateComparisonDraftRequest>["source"]) {
                const bookmark = { draftSlugId: randomBytes(5).toString("base64url") };
                const result = await post({
                    action: "comparisons/duplicate",
                    userId,
                    payload: { ...bookmark, projectSlugId, source },
                });
                expect(result.json()).toEqual(bookmark);
                const reopened = await post({
                    action: "comparisons/resolve",
                    userId: collaborator,
                    payload: bookmark,
                });
                expect(reopened.json()).toMatchObject({
                    kind: "draft",
                    draft: {
                        revision: 0,
                        change: { comparisonMethod, seedItems: change.seedItems },
                    },
                });
                return bookmark;
            }
            await copy({ kind: "draft", draftSlugId });

            const publish = await post({
                action: "comparisons/publish",
                userId,
                payload: { draftSlugId, expectedRevision: 2 },
            });
            expect(publish.statusCode).toBe(200);
            const outcome = Dto.publishConversationDraftResponse.parse(publish.json());
            if (!outcome.success) throw new Error("Comparison did not publish");
            const { conversationSlugId } = outcome;

            expect(await resolve(collaborator)).toEqual({ kind: "published", conversationSlugId });
            expect(await resolve(outsider)).toEqual({ kind: "unavailable" });

            const [published] = await db.select({
                method: schema.rankingConversationConfigTable.rankingMode,
                allowParticipantStatements: schema.rankingConversationConfigTable.allowParticipantStatements,
            })
                .from(schema.conversationTable)
                .innerJoin(
                    schema.rankingConversationConfigTable,
                    eq(schema.rankingConversationConfigTable.id, schema.conversationTable.rankingConfigId),
                )
                .where(eq(schema.conversationTable.slugId, conversationSlugId));
            expect(published).toEqual({
                method: comparisonMethod,
                allowParticipantStatements: change.allowParticipantStatements,
            });

            const bookmark = await copy({ kind: "published", conversationSlugId });
            const discard = await post({
                action: "comparisons/discard",
                userId,
                payload: { ...bookmark, expectedRevision: 0 },
            });
            expect(discard.json()).toEqual({ success: true });
            const discarded = await post({
                action: "comparisons/resolve",
                userId: collaborator,
                payload: bookmark,
            });
            expect(discarded.json()).toEqual({ kind: "discarded", revision: 1 });
        },
    );

    it("discards an unconfigured legacy Prioritizing draft from its comparison bookmark", async () => {
        const { userId, createDraft } = await project();
        const { id } = await createDraft("prioritizing");
        const [bookmark] = await db.select({ draftSlugId: schema.conversationDraftTable.slugId })
            .from(schema.conversationDraftTable).where(eq(schema.conversationDraftTable.id, id));
        const opened = await post({ action: "comparisons/resolve", userId, payload: bookmark });
        expect(opened.json()).toMatchObject({ kind: "draft", draft: { revision: 0 } });
        const discarded = await post({
            action: "comparisons/discard", userId, payload: { ...bookmark, expectedRevision: 0 },
        });
        expect(discarded.json()).toEqual({ success: true });
        const reopened = await post({ action: "comparisons/resolve", userId, payload: bookmark });
        expect(reopened.json()).toEqual({ kind: "discarded", revision: 1 });
    });

    const sourceDefaults = {
        isIndexed: false,
        participationMode: "guest",
    };

    it("saves and replaces version-pinned draft sources without changing manual seeds or publishing", async () => {
        const { userId, projectSlug, projectSlugId, organizationId, createDraft } = await project();
        const fieldId = randomUUID();
        const detailField = randomUUID();
        const detail = "a".repeat(4_990);
        const createSource = async (settings: object) => {
            const result = await conversationWrite.create({
                userId,
                displayLanguage: "en",
                request: Dto.createNewConversationRequest.parse({
                    conversationTitle: "Published source",
                    ...sourceDefaults,
                    seedOpinionList: [],
                    ...settings,
                }),
            });
            if (!result.success) throw new Error(result.failure.reason);
            return result.conversationSlugId;
        };
        const gathering = {
            sourceType: "gathering",
            sourceConversationSlugId: await createSource({
                conversationType: "gathering",
                gathering: {
                    gatheringMode: "new",
                    responseVisibility: "facilitators",
                    responseFormat: [
                        {
                            fieldId,
                            label: "Idea <1>",
                            required: true,
                            characterLimit: 100,
                        },
                        {
                            fieldId: detailField,
                            label: "Details",
                            required: true,
                            characterLimit: 5000,
                        },
                    ],
                },
            }),
        };
        await addResponses({ slug: gathering.sourceConversationSlugId, values: [["<x>\n&", detail]] });
        const mappingSlug = await createSource({
            conversationType: "polis",
            seedOpinionList: ["Mapping idea"],
        });
        const target = await createDraft("prioritizing");
        const set = (
            draftId: string,
            expectedRevision: number,
            linkedConversation: object | null,
            viewer = userId,
        ) =>
            post({
                action: "set-linked-conversation",
                userId: viewer,
                payload: { draftId, expectedRevision, linkedConversation },
            });
        const manual = {
            conversationType: "prioritizing",
            prioritizationType: "qv",
            seedStatements: [{ content: "Manual" }],
        };
        const save = (expectedRevision: number) =>
            post({
                action: "save",
                userId,
                payload: {
                    draftId: target.id,
                    expectedRevision,
                    content: manual,
                },
            });
        expect((await save(0)).statusCode).toBe(200);
        const race = await Promise.all([
            set(target.id, 1, gathering),
            set(target.id, 1, gathering),
        ]);
        expect(race.map((res) => res.statusCode).sort()).toEqual([200, 409]);
        const get = async () =>
            Dto.conversationDraft.parse(
                (
                    await post({
                        action: "get",
                        userId,
                        payload: { draftId: target.id },
                    })
                ).json(),
            );
        const pinned = await get();
        const linked = pinned.linkedConversation;
        if (
            linked?.sourceType !== "gathering" ||
            !linked.selectedResponses?.length
        )
            throw new Error("Expected a pinned Gathering response");
        expect(linked.closeSourceOnPublish).toBe(true);
        const [pin] = linked.selectedResponses;
        const imported = `<p><strong>Idea &lt;1&gt;</strong></p><p>&lt;x&gt;<br />&amp;</p><p><strong>Details</strong></p><p>${detail}</p>`;
        expect(pinned.linkedPrioritizingItems).toEqual([
            {
                sourceVersion: pin.sourceVersion,
                originKind: "copy",
                content: imported,
            },
        ]);
        expect(
            (
                await set(target.id, 2, {
                    ...linked,
                    selectedResponses: [
                        { ...pin, sourceVersion: randomUUID() },
                    ],
                })
            ).statusCode,
        ).toBe(409);
        expect(
            (
                await set(target.id, 2, {
                    ...linked,
                    selectedResponses: [pin, pin],
                })
            ).statusCode,
        ).toBe(409);
        expect(Dto.conversationDraft.parse((await save(2)).json()).linkedConversation).toEqual(linked);
        // Edit and switch method atomically, then recover the original classification on undo.
        const saveEdited = (
            expectedRevision: number,
            content: object,
            html: string,
        ) =>
            post({
                action: "save",
                userId,
                payload: {
                    draftId: target.id,
                    expectedRevision,
                    content,
                    linkedPrioritizingItemEdits: [
                        { sourceVersion: pin.sourceVersion, content: html },
                    ],
                },
            });
        const comparisons = {
            conversationType: "prioritizing",
            prioritizationType: "comparisons",
            comparisonMethod: "bws",
            seedOpinionList: ["Manual"],
        };
        const edited = Dto.conversationDraft.parse(
            (await saveEdited(3, comparisons, "<p onclick='bad()'>Shorter</p>")).json(),
        );
        expect(edited).toMatchObject({
            content: { ...comparisons, allowParticipantStatements: false },
            linkedPrioritizingItems: [
                {
                    content: "<p>Shorter</p>",
                    originKind: "adaptation",
                    sourceVersion: pin.sourceVersion,
                },
            ],
        });
        const [linkedBookmark] = await db
            .select({ draftSlugId: schema.conversationDraftTable.slugId })
            .from(schema.conversationDraftTable)
            .where(eq(schema.conversationDraftTable.id, target.id));
        const duplicateSlugId = randomBytes(5).toString("base64url");
        const duplicate = await post({
            action: "comparisons/duplicate", userId,
            payload: {
                draftSlugId: duplicateSlugId,
                projectSlugId,
                source: { kind: "draft", draftSlugId: linkedBookmark.draftSlugId },
            },
        });
        expect(duplicate.statusCode).toBe(200);
        const copy = await post({
            action: "comparisons/resolve", userId,
            payload: { draftSlugId: duplicateSlugId },
        });
        expect(copy.json()).toMatchObject({
            kind: "draft",
            draft: { change: { seedItems: ["Manual"] } },
        });
        const retained = Dto.conversationDraft.parse((await set(target.id, 4, linked)).json());
        expect(retained.linkedPrioritizingItems).toEqual(edited.linkedPrioritizingItems);
        const restored = Dto.conversationDraft.parse((await saveEdited(5, manual, imported)).json());
        expect(restored.linkedPrioritizingItems).toEqual(pinned.linkedPrioritizingItems);
        const [{ opinionSlugId, sourceVersion }] =
            Dto.listLinkedMappingOpinionsResponse.parse(
                (
                    await post({
                        action: "list-linked-mapping-opinions",
                        userId,
                        payload: {
                            draftId: target.id,
                            sourceConversationSlugId: mappingSlug,
                        },
                    })
                ).json(),
            ).opinions;
        const catalogue = (viewer: string) => post({
            action: "linked/mapping-catalogue",
            userId: viewer,
            payload: { projectSlugId, sourceConversationSlugId: mappingSlug },
        });
        expect((await catalogue(userId)).json()).toEqual({
            kind: "unranked",
            opinions: [{ opinionSlugId, sourceVersion, content: "Mapping idea" }],
        });
        expect((await catalogue(await createUser())).statusCode).toBe(404);
        const mapping = {
            sourceType: "polis",
            sourceConversationSlugId: mappingSlug,
            selectedOpinions: [{ opinionSlugId, sourceVersion }],
            closeSourceOnPublish: false,
        };
        expect((await set(target.id, 6, mapping)).json()).toMatchObject({
            revision: 7,
            content: manual,
            linkedConversation: mapping,
            linkedPrioritizingItems: [
                { sourceVersion, originKind: "copy", content: "Mapping idea" },
            ],
        });
        expect(
            (
                await post({
                    action: "publish",
                    userId,
                    payload: { draftId: target.id, expectedRevision: 7 },
                })
            ).json(),
        ).toMatchObject({
            success: false,
            failure: { target: "draft", reason: "invalid_configuration" },
        });
        const manager = await createUser();
        await setOrganizationMembershipRole({
            db,
            userId: manager,
            organizationId,
            role: "moderator",
        });
        expect((await set(target.id, 7, null, manager)).statusCode).toBe(404);
        const removeLinked = (version: string) => post({
            action: "qv/save",
            userId,
            payload: {
                ...linkedBookmark,
                saveId: randomUUID(),
                expectedRevision: 7,
                change: { removedLinkedVersions: [version] },
            },
        });
        expect((await removeLinked(randomUUID())).statusCode).toBe(409);
        expect((await removeLinked(sourceVersion)).statusCode).toBe(200);
        expect(await get()).toMatchObject({
            revision: 8,
            linkedConversation: { ...mapping, selectedOpinions: [] },
            linkedPrioritizingItems: [],
            content: manual,
        });
        expect((await set(target.id, 8, null)).json()).not.toHaveProperty(
            "linkedConversation",
        );
        const unlinked = await get();
        expect(unlinked.content).toMatchObject(manual);
        expect(unlinked.linkedPrioritizingItems).toBeUndefined();
        const relinked = await post({
            action: "save",
            userId,
            payload: {
                draftId: target.id,
                expectedRevision: 9,
                content: manual,
                linkedConversation: mapping,
                linkedPrioritizingItemEdits: [{ sourceVersion, content: "Reworded" }],
            },
        });
        expect(relinked.json()).toMatchObject({
            linkedConversation: mapping,
            linkedPrioritizingItems: [{ sourceVersion, content: "Reworded", originKind: "adaptation" }],
        });
        // A selection saved by the previous API has pins but no draft documents yet.
        const older = await createDraft("prioritizing");
        await db
            .update(schema.conversationDraftTable)
            .set({ content: { linkedConversation: linked } })
            .where(eq(schema.conversationDraftTable.id, older.id));
        const hydrated = await post({
            action: "save",
            userId,
            payload: {
                draftId: older.id,
                expectedRevision: 0,
                content: { conversationType: "prioritizing" },
            },
        });
        expect(hydrated.json()).toMatchObject({
            content: { prioritizationType: "qv" },
            linkedPrioritizingItems: [
                {
                    sourceVersion: pin.sourceVersion,
                    content: imported,
                    originKind: "copy",
                },
            ],
        });
        const addSubmissions = await post({
            action: "save",
            userId,
            payload: {
                draftId: older.id,
                expectedRevision: 1,
                content: { ...comparisons, allowParticipantStatements: true },
            },
        });
        expect(addSubmissions.statusCode).toBe(400);
        const amendment = await createDraft("gathering");
        expect((await set(amendment.id, 0, linked)).statusCode).toBe(400);
        const selected = Dto.conversationDraft.parse((await set(amendment.id, 0, gathering)).json());
        expect(selected.linkedConversation).toEqual({ ...gathering, closeSourceOnPublish: true });
        const independent = Dto.conversationDraft.parse(
            (
                await post({
                    action: "duplicate",
                    userId,
                    payload: { projectSlug, draftId: amendment.id },
                })
            ).json(),
        );
        expect(independent.linkedConversation).toBeUndefined();
        expect(independent.content).toMatchObject({
            gathering: {
                gatheringMode: "new",
                allowNewResponses: true,
                responseVisibility: "facilitators",
                responseFormat: [{ label: "Idea <1>" }, { label: "Details" }],
            },
        });
        await db
            .update(schema.conversationTable)
            .set({ currentContentId: null })
            .where(
                eq(
                    schema.conversationTable.slugId,
                    gathering.sourceConversationSlugId,
                ),
            );
        expect((await set(target.id, 10, gathering)).statusCode).toBe(404);
    });

    function duplicate({
        userId,
        projectSlug,
        conversationSlugId,
    }: {
        userId: string;
        projectSlug: string;
        conversationSlugId: string;
    }) {
        return post({
            action: "duplicate",
            userId,
            payload: { projectSlug, conversationSlugId },
        });
    }

    it("requires a current project email for full draft saves and copies with updates enabled", async () => {
        const { userId, projectId, projectSlug, createDraft } = await project();
        const { id: draftId } = await createDraft("polis");
        const save = () =>
            post({
                action: "save",
                userId,
                payload: {
                    draftId,
                    expectedRevision: 0,
                    content: {
                        conversationType: "polis",
                        conversationTitle: "Garden",
                        conversationEmailUpdateEnabledOverride: true,
                    },
                },
            });
        expect((await save()).statusCode).toBe(400);
        await db.insert(schema.projectContactTable).values({
            projectId,
            email: "garden@example.org",
        });
        expect((await save()).statusCode).toBe(200);
        await db
            .update(schema.projectContactTable)
            .set({ deletedAt: new Date() })
            .where(eq(schema.projectContactTable.projectId, projectId));
        const copy = await post({
            action: "duplicate",
            userId,
            payload: { projectSlug, draftId },
        });
        expect(copy.statusCode).toBe(400);
    });

    it("duplicates the saved setup of an incomplete draft with a localized, bounded title and fresh field identities", async () => {
        const { userId, projectSlug, createDraft } = await project();
        const source = await createDraft("gathering");
        const fieldId = randomUUID();
        const prefix = "A".repeat(141);
        const saved = Dto.conversationDraft.parse(
            (
                await post({
                    action: "save",
                    userId,
                    payload: {
                        draftId: source.id,
                        expectedRevision: 0,
                        content: {
                            conversationType: "gathering",
                            conversationTitle: `${prefix}👩‍🔬`,
                            gathering: {
                                gatheringMode: "new",
                                responseFormat: [{ fieldId }],
                            },
                        },
                    },
                })
            ).json(),
        );
        const payload = { projectSlug, draftId: source.id };
        expect(
            (
                await post({
                    action: "duplicate",
                    userId: await createUser(),
                    payload,
                })
            ).statusCode,
        ).toBe(404);
        expect(
            (
                await post({
                    action: "duplicate",
                    userId,
                    payload: { ...payload, conversationSlugId: "abcdefgh" },
                })
            ).statusCode,
        ).toBe(400);
        const copy = Dto.conversationDraft.parse(
            (
                await post({
                    action: "duplicate",
                    userId,
                    payload,
                    language: "fr",
                })
            ).json(),
        );
        expect(copy.id).not.toBe(source.id);
        expect(copy.revision).toBe(0);
        expect(copy.conversationTitle).toBe(`${prefix} (copie)`);
        if (
            copy.content.conversationType !== "gathering" ||
            copy.content.gathering?.gatheringMode !== "new"
        )
            throw new Error("Missing copied Gathering setup");
        const copiedField =
            copy.content.gathering.responseFormat?.at(0)?.fieldId;
        expect(copiedField).toBeDefined();
        expect(copiedField).not.toBe(fieldId);
        expect(
            (
                await post({
                    action: "get",
                    userId,
                    payload: { draftId: source.id },
                })
            ).json(),
        ).toEqual(saved);
        await post({
            action: "discard",
            userId,
            payload: { draftId: source.id, expectedRevision: saved.revision },
        });
        expect(
            (await post({ action: "duplicate", userId, payload })).statusCode,
        ).toBe(404);
    });

    it("rejects a historical QV item over the draft write limit without creating a duplicate", async () => {
        const { userId, projectSlug, projectId } = await project();
        const created = await conversationWrite.create({
            userId,
            displayLanguage: "en",
            request: Dto.createNewConversationRequest.parse({
                conversationType: "prioritizing",
                prioritizationType: "qv",
                creditPricing: "quadratic",
                conversationTitle: "Priorities",
                ...sourceDefaults,
                seedStatements: [{ content: "First" }],
            }),
        });
        if (!created.success)
            throw new Error(`QV source: ${created.failure.reason}`);
        const { conversationSlugId } = created;
        const [item] = await db
            .select({
                currentContentId: schema.rankingItemTable.currentContentId,
            })
            .from(schema.rankingItemTable)
            .innerJoin(
                schema.conversationTable,
                eq(
                    schema.rankingItemTable.conversationId,
                    schema.conversationTable.id,
                ),
            )
            .where(eq(schema.conversationTable.slugId, conversationSlugId));
        if (item.currentContentId === null) throw new Error("Missing QV seed");
        // Historical documents can fit the overall draft budget but exceed
        // today's 60,000-byte limit for a single item.
        const text = "界".repeat(20_001);
        await db
            .update(schema.rankingItemContentTable)
            .set({ content: text, contentPlainText: text })
            .where(
                eq(schema.rankingItemContentTable.id, item.currentContentId),
            );
        expect(
            (await duplicate({ userId, projectSlug, conversationSlugId }))
                .statusCode,
        ).toBe(400);
        expect(
            await db.$count(
                schema.conversationDraftTable,
                eq(schema.conversationDraftTable.projectId, projectId),
            ),
        ).toBe(0);
    });

    it("duplicates Mapping settings and survey definitions without contribution or survey identities", async () => {
        const { userId, projectSlugId, projectSlug, organizationId } = await project();
        const created = await conversationWrite.create({
            userId,
            displayLanguage: "en",
            request: Dto.createNewConversationRequest.parse({
                conversationType: "polis",
                conversationTitle: "Transit",
                conversationBody: "A new route",
                ...sourceDefaults,
                votingPresentation: "one_at_a_time",
                allowParticipantStatements: false,
                aiLabelingEnabled: false,
                seedOpinionList: ["Organizer", "Participant"],
            }),
        });
        if (!created.success)
            throw new Error("Missing conversation to duplicate");
        const { conversationSlugId } = created;
        const [source] = await db
            .select({ id: schema.conversationTable.id })
            .from(schema.conversationTable)
            .where(eq(schema.conversationTable.slugId, conversationSlugId));
        const [participant] = await db
            .select({ id: schema.opinionTable.id })
            .from(schema.opinionTable)
            .where(eq(schema.opinionTable.conversationId, source.id))
            .orderBy(schema.opinionTable.id)
            .offset(1);
        await db
            .update(schema.opinionTable)
            .set({ isSeed: false, authorId: await createUser() })
            .where(eq(schema.opinionTable.id, participant.id));
        await db.transaction((tx) =>
            setSurveyConfigForConversation({
                db: tx,
                now: new Date(),
                conversationId: source.id,
                conversationSlugId,
                surveyConfig: {
                    questions: [
                        {
                            questionType: "choice",
                            choiceDisplay: "list",
                            questionText: "Route?",
                            isRequired: false,
                            displayOrder: 0,
                            isPublicAggregateSuppressionEnabled: true,
                            constraints: { type: "choice", minSelections: 1 },
                            options: [
                                { optionText: "East", displayOrder: 0 },
                                {
                                    optionText: "West",
                                    displayOrder: 1,
                                },
                            ],
                        },
                    ],
                },
            }),
        );
        const moderator = await createUser();
        await setOrganizationMembershipRole({
            db,
            organizationId,
            userId: moderator,
            role: "moderator",
        });
        expect(
            (
                await duplicate({
                    userId: moderator,
                    projectSlug,
                    conversationSlugId,
                })
            ).statusCode,
        ).toBe(404);
        const other = await project();
        expect(
            (await duplicate({ ...other, conversationSlugId })).statusCode,
        ).toBe(404);
        const draft = Dto.conversationDraft.parse(
            (
                await duplicate({
                    userId,
                    projectSlug,
                    conversationSlugId,
                })
            ).json(),
        );
        expect(draft).not.toHaveProperty("linkedConversation");
        expect(draft.content).toMatchObject({
            conversationType: "polis",
            conversationTitle: "Transit (Copy)",
            conversationBody: "A new route",
            seedOpinionList: ["Organizer"],
            votingPresentation: "one_at_a_time",
            allowParticipantStatements: false,
            aiLabelingEnabled: false,
            isIndexed: false,
            participationMode: "guest",
        });
        const bookmark = { draftSlugId: randomBytes(5).toString("base64url") };
        const payload = {
            projectSlugId,
            ...bookmark,
            source: { kind: "published", conversationSlugId },
        };
        expect((await post({ action: "mapping/duplicate", userId: moderator, payload })).statusCode).toBe(404);
        expect((await post({ action: "mapping/duplicate", userId, payload })).json()).toEqual(bookmark);
        expect((await post({ action: "mapping/preview", userId, payload: bookmark })).json()).toMatchObject({
            kind: "draft",
            conversationBody: "A new route",
            seedOpinions: ["Organizer"],
            linkedSeedOpinions: [],
        });
        if (draft.content.conversationType !== "polis")
            throw new Error("Expected Mapping");
        const question = draft.content.surveyConfig?.questions.at(0);
        if (question?.questionType !== "choice")
            throw new Error("Missing duplicated survey");
        expect(question.questionSlugId).toBeUndefined();
        expect(question.options.map((option) => option.optionSlugId)).toEqual([
            undefined,
            undefined,
        ]);
        expect(question.options).toMatchObject([
            { optionText: "East" },
            { optionText: "West" },
        ]);
        const sourceSurvey = await getSurveyConfigForConversation({
            db,
            conversationId: source.id,
        });
        await db
            .update(schema.conversationTable)
            .set({ deletedAt: new Date(), currentContentId: null })
            .where(eq(schema.conversationTable.id, source.id));
        expect(
            (await duplicate({ userId, projectSlug, conversationSlugId }))
                .statusCode,
        ).toBe(404);
        const independent = Dto.publishConversationDraftResponse.parse(
            (
                await post({
                    action: "publish",
                    userId,
                    payload: { draftId: draft.id, expectedRevision: 0 },
                })
            ).json(),
        );
        if (!independent.success)
            throw new Error("Draft with duplicated survey failed to publish");
        const [target] = await db
            .select({ id: schema.conversationTable.id })
            .from(schema.conversationTable)
            .where(
                eq(
                    schema.conversationTable.slugId,
                    independent.conversationSlugId,
                ),
            );
        const targetSurvey = await getSurveyConfigForConversation({
            db,
            conversationId: target.id,
        });
        const oldQuestion = sourceSurvey?.questions.at(0),
            newQuestion = targetSurvey?.questions.at(0);
        if (
            oldQuestion?.questionType !== "choice" ||
            newQuestion?.questionType !== "choice"
        )
            throw new Error("Missing published survey definitions");
        expect(newQuestion.questionSlugId).toBeDefined();
        expect(newQuestion.questionSlugId).not.toBe(oldQuestion.questionSlugId);
        for (const option of newQuestion.options) {
            expect(option.optionSlugId).toBeDefined();
            expect(
                oldQuestion.options.map((old) => old.optionSlugId),
            ).not.toContain(option.optionSlugId);
        }
    });

    async function queuedGatheringToPolisDraft(languages?: {
        gathering: SupportedSpokenLanguageCodes | null;
        project: SupportedSpokenLanguageCodes | null;
    }) {
        const { userId, projectSlug, projectId, organizationId } =
            await project();
        const fieldId = randomUUID();
        const source = await conversationWrite.create({
            userId,
            displayLanguage: "en",
            request: Dto.createNewConversationRequest.parse({
                conversationType: "gathering",
                conversationTitle: "Funding policy",
                ...sourceDefaults,
                gathering: {
                    gatheringMode: "new",
                    responseVisibility: "facilitators",
                    responseFormat: [
                        {
                            fieldId,
                            label: "Recommendation",
                            required: true,
                            characterLimit: 5000,
                        },
                    ],
                },
            }),
        });
        if (!source.success) throw new Error("Missing source");
        await addResponses({ slug: source.conversationSlugId, values: [["Fund heating first"], ["Fund insulation first"]] });
        if (languages) {
            await db
                .update(schema.conversationContentTable)
                .set({ sourceLanguageCode: languages.gathering })
                .from(schema.conversationTable)
                .where(
                    and(
                        eq(
                            schema.conversationTable.slugId,
                            source.conversationSlugId,
                        ),
                        eq(
                            schema.conversationContentTable.id,
                            schema.conversationTable.currentContentId,
                        ),
                    ),
                );
            await db
                .update(schema.projectContentTable)
                .set({ sourceLanguageCode: languages.project })
                .where(eq(schema.projectContentTable.projectId, projectId));
        }
        const service = createConversationDraftService({
            db,
            createConversation: conversationWrite.create,
            gatheringToPolisConfig: {
                provider: "simulated",
                model: "synthetic",
                checkModel: "synthetic",
            },
        });
        const draft = await service.create({
            userId,
            request: { projectSlug, conversationType: "polis" },
        });
        const get = () =>
            service.get({ userId, request: { draftId: draft.id } });
        const content = {
            conversationType: "polis" as const,
            conversationTitle: "Where should funding go?",
            seedOpinionList: ["Original manual"],
        };
        const link = {
            sourceType: "gathering" as const,
            sourceConversationSlugId: source.conversationSlugId,
            closeSourceOnPublish: false,
        };
        const queued = await service.save({
            userId,
            request: {
                draftId: draft.id,
                expectedRevision: 0,
                content,
                linkedConversation: link,
            },
        });
        expect(queued.mappingGeneration?.status).toBe("queued");
        expect(queued.mappingSuggestions).toBeUndefined();
        const pins = queued.linkedConversation;
        if (pins?.sourceType !== "gathering" || !pins.selectedResponses)
            throw new Error("Missing pins");
        const onEvent = vi.fn<(event: GatheringToPolisLogEvent) => void>();
        const worker = (provider: GenerationProvider) =>
            createGatheringToPolisWorker({
                database: db,
                signal: new AbortController().signal,
                providerKind: "simulated",
                provider,
                onEvent,
                onApplicationError: vi.fn(),
            });
        return {
            worker,
            onEvent,
            service,
            get,
            content,
            link,
            queued,
            draft,
            pins: pins.selectedResponses,
            userId,
            projectId,
            organizationId,
        };
    }

    it.each([
        { gathering: "pl", project: "fr", expected: "pl" },
        { gathering: null, project: "fr", expected: undefined },
        { gathering: null, project: null, expected: undefined },
    ] as const)(
        "uses output language $expected with Gathering $gathering and project $project regardless of response language",
        async ({ gathering, project, expected }) => {
            const { worker, get, draft, userId, link } =
                await queuedGatheringToPolisDraft({
                    gathering,
                    project,
                });
            const page = await post({
                action: "list-linked-conversations",
                userId,
                payload: { draftId: draft.id },
            });
            expect(page.statusCode).toBe(200);
            const { conversations } = Dto.listLinkedConversationsResponse.parse(
                page.json(),
            );
            expect(
                conversations.map((source) => [
                    source.conversationSlugId,
                    source.sourceLanguageCode,
                ]),
            ).toEqual([[link.sourceConversationSlugId, expected]]);
            const success = createSimulatedProvider("success");
            const observed = new Set<string | undefined>();
            const instructions: string[] = [];
            await worker(async (turn) => {
                if (
                    turn.request.stage === "write" ||
                    turn.request.stage === "omissions"
                ) {
                    observed.add(turn.context.language);
                    instructions.push(buildConverseInput(turn).system[0].text);
                }
                return await success(turn);
            }).runOne();
            expect((await get()).mappingSuggestions).toHaveLength(2);
            expect(observed).toEqual(new Set([expected]));
            for (const prompt of instructions) {
                if (expected)
                    expect(prompt).toContain(
                        `Write the suggested statements in ${expected}`,
                    );
                else
                    expect(prompt).not.toContain(
                        "Write the suggested statements in",
                    );
            }
        },
    );

    it("hydrates a pin-only Mapping draft on ordinary save without starting AI work", async () => {
        const { userId, content, link, pins, service, worker, projectId } =
            await queuedGatheringToPolisDraft();
        await worker(createSimulatedProvider("success")).runOne();
        const [legacy] = await db
            .insert(schema.conversationDraftTable)
            .values({
                projectId,
                createdByUserId: userId,
                conversationType: "polis",
                content: { linkedConversation: { ...link, selectedResponses: pins } },
            })
            .returning({ draftId: schema.conversationDraftTable.id });
        const saved = await service.save({
            userId,
            request: { ...legacy, expectedRevision: 0, content },
        });
        expect(saved.mappingGeneration).toBeUndefined();
        expect(saved.mappingSuggestions).toHaveLength(pins.length);
    });

    it("counts retired generations toward the per-user generation limit", async () => {
        const { service, draft, userId, projectId, queued, link, pins, worker } =
            await queuedGatheringToPolisDraft();
        await db.insert(schema.gatheringToPolisGenerationTable).values(
            Array.from({ length: 4 }, () => ({
                draftId: draft.id,
                requestedBy: userId,
                projectId,
                deletedAt: sql`now()`,
            })),
        );
        await expect(
            service.setLinkedConversation({
                userId,
                request: {
                    draftId: draft.id,
                    expectedRevision: queued.revision,
                    linkedConversation: {
                        ...link,
                        selectedResponses: pins.slice(0, 1),
                    },
                },
            }),
        ).rejects.toMatchObject({ statusCode: 429 });
        await worker(createSimulatedProvider("success")).runOne();
    });

    it("requires verification only when a linked save or retry actually queues work", async () => {
        const { draft, userId, content, link, pins, get, queued, worker } =
            await queuedGatheringToPolisDraft();
        const service = createConversationDraftService({
            db,
            createConversation: conversationWrite.create,
            gatheringToPolisConfig: {
                provider: "simulated",
                model: "synthetic",
                checkModel: "synthetic",
            },
            verifyGenerationChallenge: (token) => Promise.resolve(token === "valid"),
        });
        const reordered = await service.save({
            userId,
            request: {
                draftId: draft.id,
                expectedRevision: queued.revision,
                content,
                linkedConversation: { ...link, selectedResponses: pins.toReversed() },
            },
        });
        expect(reordered.mappingGeneration).toEqual(queued.mappingGeneration);
        const replace = (turnstileToken?: string) =>
            service.setLinkedConversation({
                userId,
                turnstileToken,
                request: {
                    draftId: draft.id,
                    expectedRevision: reordered.revision,
                    linkedConversation: { ...link, selectedResponses: pins.slice(0, 1) },
                },
            });
        await expect(replace()).rejects.toMatchObject({ statusCode: 428 });
        await expect(replace("invalid")).rejects.toMatchObject({ statusCode: 403 });
        expect(await get()).toMatchObject({
            revision: reordered.revision,
            mappingGeneration: queued.mappingGeneration,
        });
        const replaced = await replace("valid");
        expect(replaced.mappingGeneration?.id).not.toBe(queued.mappingGeneration?.id);
        await worker(createSimulatedProvider("invalid-output")).runOne();
        const failed = await get();
        if (failed.mappingGeneration?.status !== "failed")
            throw new Error("Expected failed job");
        const request = {
            draftId: draft.id,
            generationId: failed.mappingGeneration.id,
            expectedRevision: failed.revision,
        };
        const retry = (turnstileToken?: string) =>
            service.retryGatheringToPolisGeneration({ userId, request, turnstileToken });
        const excerptsOnly = createConversationDraftService({
            db,
            createConversation: conversationWrite.create,
        });
        await expect(
            excerptsOnly.retryGatheringToPolisGeneration({ userId, request }),
        ).rejects.toMatchObject({ statusCode: 409 });
        await expect(retry()).rejects.toMatchObject({ statusCode: 428 });
        expect((await get()).mappingGeneration).toEqual(failed.mappingGeneration);
        const restarted = await retry("valid");
        expect(restarted.status).toBe("queued");
        expect(await retry()).toEqual(restarted);
        await worker(createSimulatedProvider("success")).runOne();
    });

    it("stops offering a retry when a failed generation expires without changing its failure", async () => {
        const { worker, draft, service, userId } =
            await queuedGatheringToPolisDraft();
        await worker(createSimulatedProvider("invalid-output")).runOne();
        const drafts = schema.conversationDraftTable;
        const [request] = await db
            .select({ draftSlugId: drafts.slugId })
            .from(drafts)
            .where(eq(drafts.id, draft.id));
        const review = () => service.readLinkedReview({ userId, request });
        const before = await review();
        expect(before.review).toMatchObject({
            mappingGeneration: { failure: "invalid_output", canRetry: true },
        });
        const jobs = schema.gatheringToPolisGenerationTable;
        await db
            .update(jobs)
            .set({ createdAt: new Date(0) })
            .where(eq(jobs.draftId, draft.id));
        expect(await review()).toMatchObject({
            revision: before.revision,
            review: {
                mappingGeneration: { failure: "invalid_output", canRetry: false },
            },
        });
    });

    it("allows only one concurrent claim of a runnable generation", async () => {
        const { worker, queued, get, onEvent } =
            await queuedGatheringToPolisDraft();
        const success = createSimulatedProvider("success");
        const claims = await Promise.all(
            Array.from({ length: 4 }, () => worker(success).runOne()),
        );
        expect(claims.filter(Boolean)).toHaveLength(1);
        expect((await get()).revision).toBe(queued.revision + 1);
        expect(onEvent.mock.calls.map(([event]) => event.outcome)).toEqual([
            "claimed",
            "ready",
        ]);
    });

    it("clears expired generation evidence without waiting for its provider to come back", async () => {
        const { worker, get, draft, queued } =
            await queuedGatheringToPolisDraft();
        await worker(createSimulatedProvider("unknown-outcome")).runOne();
        const jobs = schema.gatheringToPolisGenerationTable;
        const batches = schema.gatheringToPolisGenerationBatchTable;
        const [job] = await db
            .update(jobs)
            .set({ createdAt: new Date(0) })
            .where(eq(jobs.draftId, draft.id))
            .returning({ id: jobs.id });
        const findings = () =>
            db
                .select({
                    evidence: batches.findings,
                    deletedAt: batches.deletedAt,
                })
                .from(batches)
                .where(eq(batches.generationId, job.id));
        expect((await findings())[0].evidence).not.toBeNull();
        await expireGenerationWork(db);
        const expired = await findings();
        expect(expired).toMatchObject([{ evidence: null }]);
        expect(expired[0].deletedAt).toBeInstanceOf(Date);
        expect(await get()).toMatchObject({
            revision: queued.revision,
            mappingGeneration: {
                status: "failed",
                failure: "budget_exhausted",
            },
        });
        expect(await worker(createSimulatedProvider("success")).runOne()).toBe(
            false,
        );
    });

    it("supersedes a worker with an in-flight model reply when the selected responses change", async () => {
        const {
            worker,
            service,
            get,
            content,
            link,
            queued,
            draft,
            pins,
            userId,
        } = await queuedGatheringToPolisDraft();
        const events = new EventEmitter();
        const entered = once(events, "entered");
        const resume = once(events, "resume");
        const success = createSimulatedProvider("success");
        const obsolete = worker(async (turn) => {
            const result = await success(turn);
            events.emit("entered");
            await resume;
            return result;
        }).runOne();
        await entered;
        try {
            const changed = await service.save({
                userId,
                request: {
                    draftId: draft.id,
                    expectedRevision: 1,
                    content,
                    linkedConversation: {
                        ...link,
                        selectedResponses: pins.slice(0, 1),
                    },
                },
            });
            expect(changed.mappingGeneration?.id).not.toBe(
                queued.mappingGeneration?.id,
            );
        } finally {
            events.emit("resume");
            await obsolete;
        }
        expect((await get()).mappingSuggestions).toBeUndefined();
        await worker(success).runOne();
        expect((await get()).mappingSuggestions).toHaveLength(1);
    });

    it("authorizes manual retries, charges only new calls to the retrying facilitator and preserves edits", async () => {
        const { worker, service, get, content, draft, userId, organizationId } =
            await queuedGatheringToPolisDraft();
        const success = createSimulatedProvider("success");
        await worker(async (turn) => {
            await success(turn);
            throw aiLimit("allowance_exceeded");
        }).runOne();
        const failed = await get();
        if (failed.mappingGeneration?.status !== "failed")
            throw new Error("Expected failed job");
        expect(failed.mappingGeneration.failure).toBe("allowance_exceeded");
        const manager = await createUser();
        const retryRequest = {
            draftId: draft.id,
            generationId: failed.mappingGeneration.id,
            expectedRevision: failed.revision,
        };
        await expect(
            service.retryGatheringToPolisGeneration({
                userId: manager,
                request: { ...retryRequest, expectedRevision: 0 },
            }),
        ).rejects.toMatchObject({ statusCode: 404 });
        await setOrganizationMembershipRole({
            db,
            userId: manager,
            organizationId,
            role: "manager",
        });
        const shared = await service.get({
            userId: manager,
            request: { draftId: draft.id },
        });
        expect(shared.mappingGeneration?.status).toBe("failed");
        expect(shared.mappingGeneration?.failure).toBeUndefined();
        const retry = () =>
            service.retryGatheringToPolisGeneration({
                userId: manager,
                request: retryRequest,
            });
        const [first, second] = await Promise.all([retry(), retry()]);
        expect(first).toEqual(second);
        const [job] = await db
            .select({
                requestedBy: schema.gatheringToPolisGenerationTable.requestedBy,
            })
            .from(schema.gatheringToPolisGenerationTable)
            .where(
                eq(
                    schema.gatheringToPolisGenerationTable.id,
                    retryRequest.generationId,
                ),
            );
        expect(job.requestedBy).toBe(manager);
        let saved = false;
        await worker(async (turn) => {
            const result = await success(turn);
            if (!saved) {
                saved = true;
                await service.save({
                    userId,
                    request: {
                        draftId: draft.id,
                        expectedRevision: failed.revision,
                        content: {
                            ...content,
                            seedOpinionList: ["Later manual"],
                        },
                    },
                });
            }
            return result;
        }).runOne();
        const ready = await get();
        const usage = schema.aiUsageTable;
        const attempts = await db
            .select({ userId: usage.userId, stage: usage.stage })
            .from(usage)
            .where(eq(usage.operationId, retryRequest.generationId));
        expect(attempts.filter((row) => row.userId === userId)).toEqual([
            { userId, stage: "extract" },
        ]);
        expect(attempts).toContainEqual({ userId: manager, stage: "write" });
        expect(ready).toMatchObject({
            revision: failed.revision + 2,
            mappingGeneration: { status: "ready" },
            content: { seedOpinionList: ["Later manual"] },
        });
        expect(ready.mappingSuggestions).toHaveLength(2);
        expect(ready.mappingSuggestions?.[0].accepted).toBe(true);
    });

    it("does not spend another writing call on duplicate omissions and deduplicates the final visible wording", async () => {
        const { worker, get, onEvent } = await queuedGatheringToPolisDraft();
        const success = createSimulatedProvider("success");
        await worker(async (turn) => {
            const reply = await success(turn);
            if (turn.request.stage === "omissions")
                return [{ text: "Fund heating first", refs: [0] }];
            if (turn.request.stage !== "write") return reply;
            return [
                { text: "Original\u202e manual", refs: [0] },
                { text: "Fund heating first", refs: [0] },
                { text: "Fund heating\u202e first", refs: [0] },
            ];
        }).runOne();
        expect(onEvent).toHaveBeenCalledWith(
            expect.objectContaining({ outcome: "ready", calls: 4 }),
        );
        const { mappingSuggestions } = await get();
        expect(mappingSuggestions).toMatchObject([
            { content: "Fund heating first", accepted: true },
        ]);
        expect(mappingSuggestions?.[0].suggestionId).toBeTypeOf("string");
    });

    it("reclaims a split after one leaf committed and drains it with enqueue disabled", async () => {
        const { worker, onEvent, draft, userId, queued, content } =
            await queuedGatheringToPolisDraft();
        const split = createSimulatedProvider("truncated");
        const jobs = schema.gatheringToPolisGenerationTable;
        await worker(async (turn) => {
            const reply = await split(turn);
            if (
                turn.request.stage === "extract" &&
                turn.request.responses[0].ref === 1
            ) {
                // The second leaf received a model reply but didn't commit it before lease expiry.
                await db
                    .update(jobs)
                    .set({ availableAt: new Date(0) })
                    .where(eq(jobs.draftId, draft.id));
            }
            return reply;
        }).runOne();
        const disabled = createConversationDraftService({
            db,
            createConversation: conversationWrite.create,
        });
        const saved = await disabled.save({
            userId,
            request: {
                draftId: draft.id,
                expectedRevision: queued.revision,
                content,
            },
        });
        expect(saved.mappingGeneration).toMatchObject({
            id: queued.mappingGeneration?.id,
            status: "running",
        });
        expect(saved.mappingSuggestions).toBeUndefined();
        const extracted: number[] = [];
        const checkedForOmissions: number[] = [];
        await worker(async (turn) => {
            if (turn.request.stage === "extract")
                extracted.push(...turn.request.responses.map((row) => row.ref));
            if (turn.request.stage === "omissions")
                checkedForOmissions.push(
                    ...turn.request.responses.map((row) => row.ref),
                );
            return await split(turn);
        }).runOne();
        expect(extracted).toEqual([1]);
        expect(checkedForOmissions).toEqual([0, 1]);
        const get = () =>
            disabled.get({ userId, request: { draftId: draft.id } });
        const ready = await get();
        expect(ready.revision).toBe(saved.revision + 1);
        expect(ready.mappingGeneration).toMatchObject({
            id: queued.mappingGeneration?.id,
            status: "ready",
        });
        expect(
            ready.mappingSuggestions?.map((row) => row.content).sort(),
        ).toEqual(["Fund heating first", "Fund insulation first"]);
        expect(await worker(split).runOne()).toBe(false);
        expect(await get()).toEqual(ready);
        expect(onEvent.mock.calls.map(([event]) => event.outcome)).toEqual([
            "claimed",
            "reclaimed",
            "ready",
        ]);
        const completed = onEvent.mock.lastCall?.[0];
        if (completed?.outcome !== "ready") throw new Error("Missing ready event");
        expect(completed.attemptCount).toBe(2);
        expect(completed.ageMs).toBeTypeOf("number");
        expect(completed.reservedTokens).toBeTypeOf("number");
    });

    it("fails the whole selection when even a single extraction reply is truncated", async () => {
        const { worker, get, queued } = await queuedGatheringToPolisDraft();
        const split = createSimulatedProvider("truncated");
        await worker(async (turn) => {
            const reply = await split(turn);
            if (
                turn.request.stage === "extract" &&
                turn.request.responses[0].ref === 1
            )
                throw new GenerationError("too_large");
            return reply;
        }).runOne();
        const failed = await get();
        expect(failed).toMatchObject({
            revision: queued.revision,
            mappingGeneration: { status: "failed", failure: "input_too_large" },
        });
        expect(failed.mappingSuggestions).toBeUndefined();
    });

    it("releases the hold and charges nothing when the provider cannot start inference", async () => {
        const { worker, get, userId } = await queuedGatheringToPolisDraft();
        await worker(createSimulatedProvider("permanent-failure")).runOne();
        expect((await get()).mappingGeneration?.failure).toBe(
            "provider_configuration",
        );
        const usage = schema.aiUsageTable;
        const rows = await db
            .select({
                stage: usage.stage,
                amount: usage.amountMicros,
                settled: usage.settledAt,
            })
            .from(usage)
            .where(eq(usage.userId, userId))
            .orderBy(usage.stage);
        expect(rows).toEqual([
            { stage: "extract", amount: 0, settled: expect.any(Date) },
            { stage: "hold", amount: 0, settled: expect.any(Date) },
        ]);
    });

    it("keeps the reservation for a lost writer reply and resumes from extraction", async () => {
        const { worker, get, draft, userId } =
            await queuedGatheringToPolisDraft();
        const jobs = schema.gatheringToPolisGenerationTable;
        const counters = async () => {
            const [job] = await db
                .select({
                    calls: jobs.calls,
                    tokens: jobs.reservedTokens,
                    status: jobs.status,
                })
                .from(jobs)
                .where(eq(jobs.draftId, draft.id));
            return job;
        };
        await worker(createSimulatedProvider("unknown-outcome")).runOne();
        const lost = await counters();
        expect(lost).toMatchObject({ status: "queued", calls: 2 });
        expect(lost.tokens).toBeGreaterThan(8192);
        const usage = schema.aiUsageTable;
        const [writing] = await db
            .select()
            .from(usage)
            .where(and(eq(usage.userId, userId), eq(usage.stage, "write")));
        expect(writing.settledAt).toBeNull();
        expect(writing.amountMicros).toBe(writing.reservedMicros);
        await db
            .update(jobs)
            .set({ availableAt: new Date(0) })
            .where(eq(jobs.draftId, draft.id));
        const success = createSimulatedProvider("success");
        const stages: string[] = [];
        await worker((turn) => {
            stages.push(turn.request.stage);
            return success(turn);
        }).runOne();
        expect(stages).toEqual(["write", "omissions", "check"]);
        const resumed = await counters();
        expect(resumed).toMatchObject({ status: "ready", calls: 5 });
        expect(resumed.tokens).toBeGreaterThan(lost.tokens ?? 0);
        expect((await get()).mappingSuggestions).toHaveLength(2);
    });

    it("does not spend the last call on only half a truncated omission check", async () => {
        const { worker, get, draft } = await queuedGatheringToPolisDraft();
        const jobs = schema.gatheringToPolisGenerationTable;
        await db
            .update(jobs)
            .set({ calls: 253 })
            .where(eq(jobs.draftId, draft.id));
        const empty = createSimulatedProvider("empty");
        await worker(async (turn) => {
            const result = await empty(turn);
            if (
                turn.request.stage === "omissions" &&
                turn.request.responses.length > 1
            )
                throw new GenerationError("too_large");
            return result;
        }).runOne();
        expect((await get()).mappingGeneration?.failure).toBe(
            "budget_exhausted",
        );
        const [job] = await db
            .select({ calls: jobs.calls })
            .from(jobs)
            .where(eq(jobs.draftId, draft.id));
        expect(job.calls).toBe(255);
    });

    it.each([1_500_000, null])(
        "refuses to spend the last call before a mandatory omission pass (legacy reservations: %s)",
        async (reservedTokens) => {
            const spent = { calls: 255, reservedTokens };
            const { worker, service, get, draft, userId, queued } =
                await queuedGatheringToPolisDraft();
            const jobs = schema.gatheringToPolisGenerationTable;
            await db.update(jobs).set(spent).where(eq(jobs.draftId, draft.id));
            await worker(createSimulatedProvider("success")).runOne();
            const failed = await get();
            expect(failed).toMatchObject({
                revision: queued.revision,
                mappingGeneration: {
                    status: "failed",
                    failure: "budget_exhausted",
                },
            });
            expect(failed.mappingSuggestions).toBeUndefined();
            const [row] = await db
                .select({
                    id: jobs.id,
                    calls: jobs.calls,
                    reservedTokens: jobs.reservedTokens,
                    context: jobs.context,
                })
                .from(jobs)
                .where(eq(jobs.draftId, draft.id));
            expect(row).toMatchObject({ ...spent, context: null });
            await expect(
                service.retryGatheringToPolisGeneration({
                    userId,
                    request: {
                        draftId: draft.id,
                        expectedRevision: failed.revision,
                        generationId: row.id,
                    },
                }),
            ).rejects.toMatchObject({ statusCode: 409 });
        },
    );

    it("uses monetary capacity before dispatch, not the historical byte counter", async () => {
        const { worker, get, draft } = await queuedGatheringToPolisDraft();
        const jobs = schema.gatheringToPolisGenerationTable;
        await db
            .update(jobs)
            .set({ reservedTokens: 2_000_000 })
            .where(eq(jobs.draftId, draft.id));
        await worker(createSimulatedProvider("success")).runOne();
        expect((await get()).mappingGeneration?.status).toBe("ready");
        const policy = schema.aiBudgetPolicyTable;
        const [original] = await db
            .select()
            .from(policy)
            .where(eq(policy.provider, "simulated"));
        const next = await queuedGatheringToPolisDraft();
        try {
            await db
                .update(policy)
                .set({ operationMicros: 1 })
                .where(eq(policy.provider, "simulated"));
            await next.worker(createSimulatedProvider("success")).runOne();
            expect((await next.get()).mappingGeneration?.failure).toBe(
                "budget_exhausted",
            );
            const [row] = await db
                .select({ calls: jobs.calls })
                .from(jobs)
                .where(eq(jobs.draftId, next.draft.id));
            expect(row.calls).toBe(0);
        } finally {
            await db
                .update(policy)
                .set({ operationMicros: original.operationMicros })
                .where(eq(policy.provider, "simulated"));
        }
    });

    it("enforces the shared allowance on every turn and retains lost replies", async () => {
        const userId = await createUser();
        const provider = "bedrock";
        const model = "mistral.mistral-large-3-675b-instruct";
        const region = "us-east-1";
        const price = aiPrice({ model, region, simulated: false });
        if (!price) throw new Error("Missing test price");
        await db.insert(schema.aiBudgetPolicyTable).values({
            provider,
            userMicros: 1000,
            operationMicros: 1000,
            platformMicros: 2000,
        });
        const personal = () => readAiUsage({ database: db, userId, provider });
        const reserve = (dispatch: AiDispatch) =>
            db.transaction(async (tx) => await reserveAi({ tx, dispatch }));
        const base = {
            userId,
            provider,
            model,
            region,
            reserveMicros: 600,
            futureMicros: 0,
        } as const;
        const results = await Promise.allSettled([
            reserve({ ...base, operationId: randomUUID(), stage: "seed" }),
            reserve({ ...base, operationId: randomUUID(), stage: "extract" }),
        ]);
        expect(results.filter((r) => r.status === "rejected")).toMatchObject([
            { reason: { reason: "allowance_exceeded" } },
        ]);
        const winner = results.find((r) => r.status === "fulfilled");
        if (!winner) throw new Error("Neither dispatch was admitted");
        const debit = schema.aiUsageTable;
        const [row] = await db
            .select()
            .from(debit)
            .where(eq(debit.id, winner.value));
        const settle = settleAi({ database: db, id: winner.value, price });
        await settle({ inputTokens: 200, outputTokens: 0, totalTokens: 200 });
        await settle({ inputTokens: 400, outputTokens: 0, totalTokens: 400 });
        await db.transaction(
            async (tx) => await releaseAiHold({ tx, ids: [row.operationId] }),
        );
        expect(await personal()).toMatchObject({
            usedPercent: 10,
            nextReleaseAt: expect.any(String),
        });
        const operationId = randomUUID();
        const extraction = await reserve({
            ...base,
            operationId,
            stage: "extract",
            reserveMicros: 800,
            futureMicros: 50,
        });
        // The lost extraction costs 800. Its forecast protects 50 for the
        // writer, leaving exactly 50 for an independent suggestion.
        await reserve({
            ...base,
            operationId: randomUUID(),
            stage: "seed",
            reserveMicros: 50,
        });
        await expect(
            reserve({
                ...base,
                operationId,
                stage: "write",
                reserveMicros: 51,
            }),
        ).rejects.toMatchObject({ reason: "allowance_exceeded" });
        const other = await createUser();
        expect(
            (await readAiUsage({ database: db, userId: other, provider }))
                ?.usedPercent,
        ).toBe(0);
        await reserve({
            ...base,
            userId: other,
            operationId: randomUUID(),
            stage: "seed",
            reserveMicros: 50,
        });
        // A new hard ceiling applies even when the next turn fits in a hold.
        const setPlatformLimit = (platformMicros: number) =>
            db
                .update(schema.aiBudgetPolicyTable)
                .set({ platformMicros })
                .where(eq(schema.aiBudgetPolicyTable.provider, provider));
        const write = () =>
            reserve({
                ...base,
                operationId,
                stage: "write",
                reserveMicros: 50,
            });
        await setPlatformLimit(1000);
        await expect(write()).rejects.toMatchObject({ reason: "platform_limit" });
        await setPlatformLimit(1950);
        const writing = await write();
        expect((await personal())?.usedPercent).toBe(100);
        await expect(
            reserve({
                ...base,
                operationId: randomUUID(),
                stage: "seed",
                reserveMicros: 1,
            }),
        ).rejects.toMatchObject({ reason: "allowance_exceeded" });
        await expect(
            reserve({
                ...base,
                userId: other,
                operationId: randomUUID(),
                stage: "seed",
                reserveMicros: 901,
            }),
        ).rejects.toMatchObject({ reason: "platform_limit" });
        // After a policy reduction, the first expiry may not free capacity.
        await db
            .update(schema.aiBudgetPolicyTable)
            .set({ userMicros: 950, operationMicros: 950 })
            .where(eq(schema.aiBudgetPolicyTable.provider, provider));
        const day = 86_400_000;
        const time = Date.now();
        await db
            .update(debit)
            .set({ createdAt: new Date(time - 2 * day) })
            .where(eq(debit.id, writing));
        await db
            .update(debit)
            .set({ createdAt: new Date(time - day) })
            .where(eq(debit.id, extraction));
        expect((await personal())?.nextReleaseAt).toBe(
            new Date(time + 29 * day).toISOString(),
        );
        await db
            .update(debit)
            .set({ createdAt: new Date(0) })
            .where(eq(debit.userId, userId));
        expect((await personal())?.usedPercent).toBe(0);
    });

    it.each(["before writing", "after checking"] as const)(
        "discards work when a selected response is hidden %s",
        async (when) => {
            const { worker, draft, pins, queued } =
                await queuedGatheringToPolisDraft();
            const success = createSimulatedProvider("success");
            const hide = () =>
                db
                    .update(schema.gatheringResponseTable)
                    .set({ moderation: "hide" })
                    .where(
                        eq(
                            schema.gatheringResponseTable.slugId,
                            pins[0].responseSlugId,
                        ),
                    );
            await worker(async (turn) => {
                if (when === "before writing" && turn.request.stage === "write")
                    await hide();
                const reply = await success(turn);
                if (when === "after checking" && turn.request.stage === "check")
                    await hide();
                return reply;
            }).runOne();
            const jobs = schema.gatheringToPolisGenerationTable;
            const [job] = await db
                .select({
                    status: jobs.status,
                    calls: jobs.calls,
                    context: jobs.context,
                })
                .from(jobs)
                .where(eq(jobs.draftId, draft.id));
            expect(job).toEqual({
                status: "needs_refresh",
                context: null,
                calls: when === "before writing" ? 1 : 4,
            });
            const [stored] = await db
                .select({ revision: schema.conversationDraftTable.revision })
                .from(schema.conversationDraftTable)
                .where(eq(schema.conversationDraftTable.id, draft.id));
            expect(stored.revision).toBe(queued.revision);
        },
    );

    it("does not dispatch a simulation snapshot routed to a Bedrock worker", async () => {
        const { draft, get, onEvent } = await queuedGatheringToPolisDraft();
        const jobs = schema.gatheringToPolisGenerationTable;
        await db
            .update(jobs)
            .set({ provider: "bedrock" })
            .where(eq(jobs.draftId, draft.id));
        const provider = vi.fn<GenerationProvider>();
        await createGatheringToPolisWorker({
            database: db,
            providerKind: "bedrock",
            provider,
            signal: new AbortController().signal,
            onEvent,
            onApplicationError: vi.fn(),
        }).runOne();
        expect(provider).not.toHaveBeenCalled();
        expect((await get()).mappingGeneration).toMatchObject({
            status: "failed",
            failure: "provider_configuration",
        });
    });

    it("rechecks selection eligibility after waiting on the generation row before dispatch", async () => {
        const { worker, draft, pins } = await queuedGatheringToPolisDraft();
        const jobs = schema.gatheringToPolisGenerationTable;
        const events = new EventEmitter();
        const atProvider = once(events, "provider");
        const reserve = once(events, "reserve");
        const success = createSimulatedProvider("success");
        const completedDispatch = vi.fn();
        const running = worker(async (turn) => {
            events.emit("provider");
            await reserve;
            const reply = await success(turn);
            completedDispatch();
            return reply;
        }).runOne();
        await atProvider;
        try {
            await db.transaction(async (tx) => {
                const [lock] = await tx
                    .select({ pid: sql<number>`pg_backend_pid()` })
                    .from(jobs)
                    .where(eq(jobs.draftId, draft.id))
                    .for("no key update");
                events.emit("reserve");
                await vi.waitFor(async () => {
                    const [row] = await client<{ waiting: boolean }[]>`
                        SELECT EXISTS (
                            SELECT FROM pg_stat_activity
                            WHERE ${lock.pid} = ANY(pg_blocking_pids(pid))
                        ) AS waiting`;
                    expect(row.waiting).toBe(true);
                });
                await tx
                    .update(schema.gatheringResponseTable)
                    .set({ moderation: "hide" })
                    .where(
                        eq(
                            schema.gatheringResponseTable.slugId,
                            pins[0].responseSlugId,
                        ),
                    );
            });
        } finally {
            events.emit("reserve");
            await running;
        }
        expect(completedDispatch).not.toHaveBeenCalled();
        expect(
            await db
                .select({ calls: jobs.calls, status: jobs.status })
                .from(jobs)
                .where(eq(jobs.draftId, draft.id)),
        ).toEqual([{ calls: 0, status: "needs_refresh" }]);
    });

    it("withholds tool rereads if the requester loses management access during a model call", async () => {
        const { worker, userId, organizationId, draft } =
            await queuedGatheringToPolisDraft();
        const success = createSimulatedProvider("success");
        const received = vi.fn();
        await worker(async (turn) => {
            const reply = await success(turn);
            if (turn.request.stage === "write") {
                await setOrganizationMembershipRole({
                    db,
                    userId,
                    organizationId,
                    role: "moderator",
                });
                received(await turn.read([0]));
            }
            return reply;
        }).runOne();
        expect(received).not.toHaveBeenCalled();
        const jobs = schema.gatheringToPolisGenerationTable;
        expect(
            await db
                .select({ status: jobs.status, calls: jobs.calls })
                .from(jobs)
                .where(eq(jobs.draftId, draft.id)),
        ).toEqual([{ status: "needs_refresh", calls: 2 }]);
    });

    it("checks facilitator access before dispatch and preserves checkpoints across reorder and lease reclaim", async () => {
        const {
            worker,
            service,
            get,
            content,
            link,
            queued: next,
            draft,
            pins,
            userId,
            organizationId,
        } = await queuedGatheringToPolisDraft();
        const success = createSimulatedProvider("success");
        const events = new EventEmitter();
        const blocked = vi.fn(success);
        await setOrganizationMembershipRole({
            db,
            userId,
            organizationId,
            role: "moderator",
        });
        await worker(blocked).runOne();
        expect(blocked).not.toHaveBeenCalled();
        await setOrganizationMembershipRole({
            db,
            userId,
            organizationId,
            role: "manager",
        });
        expect((await get()).mappingGeneration).toMatchObject({
            id: next.mappingGeneration?.id,
            status: "needs_refresh",
        });

        const fresh = await service.save({
            userId,
            request: {
                draftId: draft.id,
                expectedRevision: next.revision,
                content,
                linkedConversation: link,
            },
        });
        const active = fresh.mappingGeneration;
        if (!active) throw new Error("Missing generation after refresh");
        // Lose the lease after extraction has committed, while the writer is in flight.
        const writing = once(events, "writing");
        const release = once(events, "release");
        const late = worker(async (turn) => {
            const result = await success(turn);
            if (turn.request.stage === "write") {
                events.emit("writing");
                await release;
            }
            return result;
        }).runOne();
        await writing;
        try {
            const reordered = await service.save({
                userId,
                request: {
                    draftId: draft.id,
                    expectedRevision: fresh.revision,
                    content,
                    linkedConversation: {
                        ...link,
                        selectedResponses: pins.toReversed(),
                    },
                },
            });
            expect(reordered.mappingGeneration?.id).toBe(active.id);
            await db
                .update(schema.gatheringToPolisGenerationTable)
                .set({ availableAt: new Date(0) })
                .where(
                    eq(schema.gatheringToPolisGenerationTable.id, active.id),
                );
            let resumedExtractions = 0;
            const comparisons: { candidate: string; source: string }[] = [];
            await worker(async (turn) => {
                if (turn.request.stage === "extract") resumedExtractions++;
                if (turn.request.stage === "check") {
                    const { responses, candidates } = turn.request;
                    for (const candidate of candidates)
                        comparisons.push({
                            candidate: candidate.text,
                            source:
                                responses.find(
                                    (r) => r.ref === candidate.refs[0],
                                )?.fields[0].value ?? "",
                        });
                }
                return await success(turn);
            }).runOne();
            expect(resumedExtractions).toBe(0);
            expect(comparisons).toHaveLength(2);
            for (const { candidate, source } of comparisons)
                expect(candidate).toBe(source);
        } finally {
            events.emit("release");
            await late;
        }
        expect((await get()).revision).toBe(fresh.revision + 2);
        await db
            .update(schema.gatheringResponseTable)
            .set({ moderation: "hide" })
            .where(
                eq(
                    schema.gatheringResponseTable.slugId,
                    pins[0].responseSlugId,
                ),
            );
        await expect(get()).rejects.toMatchObject({ statusCode: 409 });
        const unlinked = await service.save({
            userId,
            request: {
                draftId: draft.id,
                expectedRevision: fresh.revision + 2,
                content,
                linkedConversation: null,
            },
        });
        expect(unlinked.mappingGeneration).toBeUndefined();
        expect(unlinked.mappingSuggestions).toBeUndefined();
    });

    it("replaces the whole Mapping review only on a saved selection change and publishes accepted wording", async () => {
        const { userId, projectSlugId, createDraft } = await project();
        const fieldId = randomUUID();
        const created = await conversationWrite.create({
            userId,
            displayLanguage: "en",
            request: Dto.createNewConversationRequest.parse({
                conversationType: "gathering",
                conversationTitle: "Bus service",
                ...sourceDefaults,
                gathering: {
                    gatheringMode: "new",
                    responseVisibility: "facilitators",
                    responseFormat: [
                        {
                            fieldId,
                            label: "Idea",
                            required: true,
                            characterLimit: 5000,
                        },
                    ],
                },
            }),
        });
        if (!created.success) throw new Error("Missing Gathering fixture");
        const sourceSlug = created.conversationSlugId;
        await addResponses({ slug: sourceSlug, values: [["Night buses"], ["Free <b>fares</b>"], ["Bus shelters"]] });
        const draft = await createDraft("polis");
        const save = (expectedRevision: number, changes: object = {}) =>
            post({
                action: "save",
                userId,
                payload: {
                    draftId: draft.id,
                    expectedRevision,
                    content: {
                        conversationType: "polis",
                        conversationTitle: "Better buses",
                        seedOpinionList: ["Manual"],
                    },
                    ...changes,
                },
            });
        const source = {
            sourceType: "gathering",
            sourceConversationSlugId: sourceSlug,
        };
        const get = async () =>
            Dto.conversationDraft.parse(
                (
                    await post({
                        action: "get",
                        userId,
                        payload: { draftId: draft.id },
                    })
                ).json(),
            );
        const initial = Dto.conversationDraft.parse(
            (await save(0, { linkedConversation: source })).json(),
        );
        const suggestion = initial.mappingSuggestions?.at(0);
        const pins = initial.linkedConversation;
        if (
            !suggestion ||
            pins?.sourceType !== "gathering" ||
            !pins.selectedResponses
        )
            throw new Error("Missing review");
        expect(initial.mappingSuggestions).toHaveLength(3);
        expect(initial.mappingSuggestions?.every((row) => row.accepted)).toBe(
            true,
        );
        expect(initial.mappingSuggestions?.map((row) => row.content)).toContain(
            "Free &lt;b&gt;fares&lt;/b&gt;",
        );
        const accepted = { ...suggestion, content: "Old edit", accepted: true };
        expect(
            (await save(1, { mappingSuggestionReviews: [
                accepted,
                ...(initial.mappingSuggestions ?? []).slice(1).map(row => ({ ...row, accepted: false })),
            ] }))
                .statusCode,
        ).toBe(200);
        expect(
            (
                await save(2, {
                    linkedConversation: {
                        ...pins,
                        closeSourceOnPublish: false,
                    },
                })
            ).statusCode,
        ).toBe(200);
        expect((await get()).mappingSuggestions?.at(0)).toEqual(accepted);
        const [{ draftSlugId }] = await db
            .select({ draftSlugId: schema.conversationDraftTable.slugId })
            .from(schema.conversationDraftTable)
            .where(eq(schema.conversationDraftTable.id, draft.id));
        type CopySource = z.infer<typeof Dto.duplicateMappingDraftRequest>["source"];
        async function copyMapping(source: CopySource, title: string, seed: string) {
            const bookmark = { draftSlugId: randomBytes(5).toString("base64url") };
            const payload = {
                ...bookmark,
                projectSlugId,
                source,
            };
            const duplicate = () => post({ action: "mapping/duplicate", userId, payload, language: "fr" });
            expect((await post({ action: "mapping/duplicate", payload })).statusCode).toBe(401);
            expect((await duplicate()).json()).toEqual(bookmark);
            expect((await duplicate()).statusCode).toBe(409);
            const resolve = () => post({ action: "mapping/resolve", userId, payload: bookmark });
            const resolved = Dto.resolveMappingDraftResponse.parse((await resolve()).json());
            if (resolved.kind !== "draft") throw Error("Copy did not resolve");
            const [first, second] = resolved.draft.seedOpinions;
            expect(resolved).toMatchObject({
                kind: "draft",
                draft: {
                    ...bookmark,
                    projectSlugId,
                    conversationTitle: title,
                    revision: 0,
                    seedOpinions: [{ content: seed }, { content: "Manual" }],
                },
            });
            const preview = await post({ action: "mapping/preview", userId, payload: bookmark });
            expect(preview.json()).toMatchObject({ kind: "draft", linkedSeedOpinions: [] });
            const saved = await post({
                action: "mapping/save",
                userId,
                payload: { ...bookmark, saveId: randomUUID(), expectedRevision: resolved.draft.revision, change: { kind: "seedOpinion", draftSeedSlugId: first.draftSeedSlugId, content: "Edit only the copy" } },
            });
            expect(saved.statusCode).toBe(200);
            expect((await resolve()).json()).toMatchObject({
                kind: "draft",
                draft: { revision: 1, seedOpinions: [{ ...first, content: "Edit only the copy" }, second] },
            });
        }
        await copyMapping(
            { kind: "draft", draftSlugId },
            "Better buses (copie)",
            "Old edit",
        );
        expect((await get()).mappingSuggestions?.at(0)).toEqual(accepted);
        const reduced = {
            ...source,
            selectedResponses: pins.selectedResponses.slice(0, 2),
        };
        expect(
            (
                await save(3, {
                    linkedConversation: reduced,
                    mappingSuggestionReviews: [accepted],
                })
            ).statusCode,
        ).toBe(409);
        expect((await get()).revision).toBe(3);
        const changed = Dto.conversationDraft.parse(
            (await save(3, { linkedConversation: reduced })).json(),
        );
        expect(changed.mappingSuggestions).toHaveLength(2);
        expect(
            changed.mappingSuggestions?.some(
                (row) =>
                    !row.accepted || row.suggestionId === accepted.suggestionId,
            ),
        ).toBe(false);
        const fresh = changed.mappingSuggestions?.at(0);
        if (!fresh) throw new Error("Missing replacement suggestion");
        expect(
            (
                await post({
                    action: "mapping/save",
                    userId,
                    payload: {
                        draftSlugId,
                        expectedRevision: 4,
                        saveId: randomUUID(),
                        change: {
                            kind: "batch",
                            mappingSuggestionReviews: [
                                { ...fresh, content: "Run buses until midnight" },
                                ...(changed.mappingSuggestions ?? []).slice(1).map(row => ({ ...row, accepted: false })),
                            ],
                        },
                    },
                })
            ).statusCode,
        ).toBe(200);
        const publish = () =>
            post({
                action: "publish",
                userId,
                payload: { draftId: draft.id, expectedRevision: 5 },
            });
        const root = schema.gatheringResponseTable;
        const hiddenSlug = reduced.selectedResponses[1].responseSlugId;
        const duplicateBookmark = randomBytes(5).toString("base64url");
        const duplicateDraft = () =>
            post({
                action: "mapping/duplicate",
                userId,
                payload: {
                    draftSlugId: duplicateBookmark,
                    projectSlugId,
                    source: { kind: "draft", draftSlugId },
                },
            });
        const [hidden] = await db
            .update(root)
            .set({ moderation: "hide" })
            .where(eq(root.slugId, hiddenSlug))
            .returning({ currentContentId: root.currentContentId });
        expect((await publish()).statusCode).toBe(409);
        expect((await duplicateDraft()).statusCode).toBe(409);
        await db
            .update(root)
            .set({ moderation: null, currentContentId: null, deletedAt: new Date() })
            .where(eq(root.slugId, hiddenSlug));
        expect((await duplicateDraft()).statusCode).toBe(409);
        await db
            .update(root)
            .set({ currentContentId: hidden.currentContentId, deletedAt: null })
            .where(eq(root.slugId, hiddenSlug));
        const responseVersion = schema.gatheringResponseContentTable;
        const pinnedVersion = reduced.selectedResponses[1].sourceVersion;
        const newerVersion = randomUUID();
        await db
            .update(responseVersion)
            .set({ publicId: newerVersion })
            .where(eq(responseVersion.publicId, pinnedVersion));
        expect((await duplicateDraft()).statusCode).toBe(409);
        await db
            .update(responseVersion)
            .set({ publicId: pinnedVersion })
            .where(eq(responseVersion.publicId, newerVersion));
        expect((await duplicateDraft()).statusCode).toBe(200);
        const result = Dto.publishConversationDraftResponse.parse(
            (await publish()).json(),
        );
        if (!result.success) throw new Error("Mapping publication failed");
        await copyMapping(
            { kind: "published", conversationSlugId: result.conversationSlugId },
            "Better buses (copie)",
            "Run buses until midnight",
        );
        const conversation = schema.conversationTable,
            opinion = schema.opinionTable,
            version = schema.opinionContentTable;
        const opinions = await db
            .select({ seed: opinion.isSeed, content: version.content })
            .from(conversation)
            .innerJoin(opinion, eq(opinion.conversationId, conversation.id))
            .innerJoin(version, eq(version.id, opinion.currentContentId))
            .where(eq(conversation.slugId, result.conversationSlugId))
            .orderBy(opinion.id);
        expect(opinions).toEqual([
            { seed: true, content: "Run buses until midnight" },
            { seed: true, content: "Manual" },
        ]);
        const [credit] = await db
            .select({
                title: schema.conversationLinkTable.sourceTitleAtPublish,
                closed: conversation.isClosed,
            })
            .from(conversation)
            .innerJoin(
                schema.conversationLinkTable,
                eq(
                    schema.conversationLinkTable.sourceConversationId,
                    conversation.id,
                ),
            )
            .where(eq(conversation.slugId, sourceSlug));
        expect(credit).toEqual({ title: "Bus service", closed: true });
        expect((await publish()).json()).toEqual(result);
        expect((await save(5, { linkedConversation: null })).statusCode).toBe(
            404,
        );
    });

    it.each(["inherited", "everyone"] as const)(
        "captures the current Gathering at publication with %s visibility",
        async (visibility) => {
            const { userId, projectSlug, createDraft } = await project();
            const conversation = schema.conversationTable;
            const field = schema.gatheringFieldTable;
            const response = schema.gatheringResponseTable;
            async function createSource(title: string) {
                const fieldId = randomUUID();
                const created = await conversationWrite.create({
                    userId,
                    displayLanguage: "en",
                    request: Dto.createNewConversationRequest.parse({
                        conversationType: "gathering",
                        conversationTitle: title,
                        ...sourceDefaults,
                        gathering: {
                            gatheringMode: "new",
                            responseVisibility: "facilitators",
                            responseFormat: [
                                {
                                    fieldId,
                                    label: "Idea",
                                    required: true,
                                    characterLimit: 100,
                                },
                            ],
                        },
                    }),
                });
                if (!created.success)
                    throw new Error("Missing source Gathering");
                await addResponses({ slug: created.conversationSlugId, values: [
                    [title],
                    ...(title === "B" && visibility === "inherited"
                        ? Array.from({ length: 999 }, (_, i) => [`Response ${String(i)}`])
                        : []),
                ] });
                const [source] = await db
                    .select({
                        id: conversation.id,
                        slug: conversation.slugId,
                        fieldId: field.id,
                        configId: field.configId,
                    })
                    .from(conversation)
                    .innerJoin(
                        field,
                        eq(field.configId, conversation.gatheringConfigId),
                    )
                    .where(eq(conversation.slugId, created.conversationSlugId));
                return source;
            }
            const a = await createSource("A");
            const b = await createSource("B");
            const draft = await createDraft("gathering");
            const link = (slug: string, revision: number) =>
                post({
                    action: "set-linked-conversation",
                    userId,
                    payload: {
                        draftId: draft.id,
                        expectedRevision: revision,
                        linkedConversation: {
                            sourceType: "gathering",
                            sourceConversationSlugId: slug,
                        },
                    },
                });
            const save = (
                revision: number,
                sourceSlug?: string,
            ) =>
                post({
                    action: "save",
                    userId,
                    payload: {
                        draftId: draft.id,
                        expectedRevision: revision,
                        linkedConversation:
                            sourceSlug === undefined
                                ? undefined
                                : {
                                      sourceType: "gathering",
                                      sourceConversationSlugId: sourceSlug,
                                  },
                        content: {
                            conversationType: "gathering",
                            conversationTitle: "Follow-up",
                            gathering: {
                                gatheringMode: "amend",
                                responseVisibility:
                                    visibility === "inherited"
                                        ? undefined
                                        : visibility,
                            },
                        },
                    },
                });
            const publish = (revision: number) =>
                post({
                    action: "publish",
                    userId,
                    payload: { draftId: draft.id, expectedRevision: revision },
                });
            expect((await save(0, a.slug)).statusCode).toBe(200);
            expect((await save(0, b.slug)).statusCode).toBe(409);
            const switched = Dto.conversationDraft.parse((await link(b.slug, 1)).json());
            if (switched.content.conversationType !== "gathering")
                throw new Error("Missing Gathering draft");
            expect(
                switched.content.gathering?.responseVisibility,
            ).toBeUndefined();
            expect((await save(2)).statusCode).toBe(200);
            const participant = await createUser();
            const late = await db.transaction((tx) =>
                insertGatheringResponse({
                    tx,
                    conversationId: b.id,
                    configId: b.configId,
                    authorId: participant,
                    answers: [{ fieldId: b.fieldId, value: "Late answer" }],
                }),
            );
            const hiddenAuthor = await createUser();
            const hidden = await db.transaction((tx) =>
                insertGatheringResponse({
                    tx,
                    conversationId: b.id,
                    configId: b.configId,
                    authorId: hiddenAuthor,
                    answers: [{ fieldId: b.fieldId, value: "Hidden answer" }],
                }),
            );
            await db
                .update(response)
                .set({ moderation: "hide" })
                .where(eq(response.id, hidden.response.id));
            const result = Dto.publishConversationDraftResponse.parse(
                (await publish(3)).json(),
            );
            if (!result.success)
                throw new Error("Gathering publication failed");
            const config = schema.gatheringConfigTable;
            const [target] = await db
                .select({
                    id: conversation.id,
                    visibility: config.responseVisibility,
                    mode: config.gatheringMode,
                })
                .from(conversation)
                .innerJoin(
                    config,
                    eq(config.id, conversation.gatheringConfigId),
                )
                .where(eq(conversation.slugId, result.conversationSlugId));
            expect(target).toMatchObject({
                mode: "amend",
                visibility:
                    visibility === "inherited" ? "facilitators" : "everyone",
            });
            const answer = schema.gatheringAnswerTable;
            const copies = await db
                .select({
                    author: response.authorId,
                    source: response.sourceConversationId,
                    version: response.sourceResponseContentId,
                    value: answer.value,
                    field: answer.fieldId,
                })
                .from(response)
                .innerJoin(
                    answer,
                    eq(answer.contentId, response.currentContentId),
                )
                .where(eq(response.conversationId, target.id))
                .orderBy(response.id);
            const otherResponses = visibility === "inherited" ? 999 : 0;
            expect(copies).toHaveLength(2 + otherResponses);
            expect(
                copies.slice(1, 1 + otherResponses).map((copy) => copy.value),
            ).toEqual(
                Array.from({ length: otherResponses }, (_, i) => `Response ${String(i)}`),
            );
            expect([copies[0], copies.at(-1)]).toMatchObject([
                { author: expect.any(String), source: b.id, value: "B" },
                {
                    author: participant,
                    source: b.id,
                    version: late.content.id,
                    value: "Late answer",
                },
            ]);
            expect(copies[0].field).not.toBe(b.fieldId);
            const isClosed = async (id: number) =>
                (
                    await db
                        .select({ closed: conversation.isClosed })
                        .from(conversation)
                        .where(eq(conversation.id, id))
                )[0].closed;
            expect(await isClosed(a.id)).toBe(false);
            expect(await isClosed(b.id)).toBe(true);
            await openConversation({
                db,
                conversationSlugId: b.slug,
                valkey: undefined,
            });
            expect((await publish(3)).json()).toEqual(result);
            expect(await isClosed(b.id)).toBe(false);
            const fromAmendment = await duplicate({
                userId,
                projectSlug,
                conversationSlugId: result.conversationSlugId,
            });
            expect(fromAmendment.statusCode).toBe(200);
            const fresh = Dto.conversationDraft.parse(fromAmendment.json());
            if (
                fresh.content.conversationType !== "gathering" ||
                fresh.content.gathering?.gatheringMode !== "new"
            )
                throw new Error("Expected a fresh Gathering");
            const form = fresh.content.gathering;
            const newField = form.responseFormat?.at(0)?.fieldId;
            expect(newField).toBeDefined();
            expect(newField).not.toBe(copies[0].field);
            expect(form.allowNewResponses).toBe(true);
            expect(form).not.toHaveProperty("seedGatheringResponses");
            expect(fresh.linkedConversation).toBeUndefined();
        },
    );

    it.each([
        { sourceType: "gathering", method: "qv", close: true },
        { sourceType: "polis", method: "bws", close: true },
        { sourceType: "polis", method: "pairwise", close: false },
        { sourceType: "gathering", method: "bws", close: false },
    ] as const)(
        "publishes $sourceType into $method once, with source closure $close",
        async ({ sourceType, method, close }) => {
            const { userId, projectSlug, createDraft } = await project();
            const fieldId = randomUUID();
            const created = await conversationWrite.create({
                userId,
                displayLanguage: "en",
                request: Dto.createNewConversationRequest.parse({
                    conversationTitle: "Source title",
                    ...sourceDefaults,
                    ...(sourceType === "polis"
                        ? {
                              conversationType: "polis",
                              seedOpinionList: ["Original"],
                          }
                        : {
                              conversationType: "gathering",
                              seedOpinionList: [],
                              gathering: {
                                  gatheringMode: "new",
                                  responseVisibility: "facilitators",
                                  responseFormat: [
                                      {
                                          fieldId,
                                          label: "Idea",
                                          required: true,
                                          characterLimit: 100,
                                      },
                                  ],
                              },
                          }),
                }),
            });
            if (!created.success) throw new Error("Missing source fixture");
            const sourceSlug = created.conversationSlugId;
            const [source] = await db
                .select({ id: schema.conversationTable.id })
                .from(schema.conversationTable)
                .where(eq(schema.conversationTable.slugId, sourceSlug));
            const draft = await createDraft("prioritizing");
            const expectedRecipients = [];
            if (sourceType === "gathering") {
                const [authorId] = await addResponses({ slug: sourceSlug, values: [["Original"]] });
                expectedRecipients.push({ userId: authorId });
            }
            if (sourceType === "polis") {
                const voter = await createUser();
                const [seed] = await db
                    .select()
                    .from(schema.opinionTable)
                    .where(eq(schema.opinionTable.conversationId, source.id));
                if (!seed.currentContentId)
                    throw new Error("Missing seed content");
                const [vote] = await db
                    .insert(schema.voteTable)
                    .values({ authorId: voter, opinionId: seed.id })
                    .returning();
                const [content] = await db
                    .insert(schema.voteContentTable)
                    .values({
                        voteId: vote.id,
                        opinionContentId: seed.currentContentId,
                        vote: "agree",
                    })
                    .returning();
                await db
                    .update(schema.voteTable)
                    .set({ currentContentId: content.id })
                    .where(eq(schema.voteTable.id, vote.id));
                expectedRecipients.push({ userId: voter });
            }
            const opinions =
                sourceType === "polis"
                    ? Dto.listLinkedMappingOpinionsResponse.parse(
                          (
                              await post({
                                  action: "list-linked-mapping-opinions",
                                  userId,
                                  payload: {
                                      draftId: draft.id,
                                      sourceConversationSlugId: sourceSlug,
                                  },
                              })
                          ).json(),
                      ).opinions
                    : [];
            const linked = Dto.conversationDraft.parse(
                (
                    await post({
                        action: "set-linked-conversation",
                        userId,
                        payload: {
                            draftId: draft.id,
                            expectedRevision: 0,
                            linkedConversation: {
                                sourceConversationSlugId: sourceSlug,
                                sourceType,
                                closeSourceOnPublish: close,
                                ...(sourceType === "polis" && {
                                    selectedOpinions: opinions.map(
                                        ({ opinionSlugId, sourceVersion }) => ({
                                            opinionSlugId,
                                            sourceVersion,
                                        }),
                                    ),
                                }),
                            },
                        },
                    })
                ).json(),
            );
            const item = linked.linkedPrioritizingItems?.at(0);
            if (!item) throw new Error("Missing linked document");
            const adapted = method === "bws";
            const manual =
                method === "qv"
                    ? Array.from(
                          { length: 150 },
                          (_, index) => `Manual ${String(index + 1)}`,
                      )
                    : ["Manual"];
            const saved = Dto.conversationDraft.parse(
                (
                    await post({
                        action: "save",
                        userId,
                        payload: {
                            draftId: draft.id,
                            expectedRevision: 1,
                            linkedPrioritizingItemEdits: adapted
                                ? [
                                      {
                                          sourceVersion: item.sourceVersion,
                                          content: "Adapted",
                                      },
                                  ]
                                : [],
                            content: {
                                conversationType: "prioritizing",
                                conversationTitle: "Follow-up",
                                ...(method === "qv"
                                    ? {
                                          prioritizationType: "qv",
                                          seedStatements: manual.map(
                                              (content) => ({ content }),
                                          ),
                                      }
                                    : {
                                          prioritizationType: "comparisons",
                                          comparisonMethod: method,
                                          seedOpinionList: manual,
                                      }),
                            },
                        },
                    })
                ).json(),
            );
            const publish = () =>
                post({
                    action: "publish",
                    userId,
                    payload: {
                        draftId: draft.id,
                        expectedRevision: saved.revision,
                    },
                });
            if (sourceType === "gathering") {
                await db
                    .update(schema.gatheringResponseTable)
                    .set({ moderation: "hide" })
                    .where(
                        eq(
                            schema.gatheringResponseTable.conversationId,
                            source.id,
                        ),
                    );
                expect((await publish()).statusCode).toBe(409);
                expect(
                    await db.$count(
                        schema.conversationLinkTable,
                        eq(
                            schema.conversationLinkTable.sourceConversationId,
                            source.id,
                        ),
                    ),
                ).toBe(0);
                await db
                    .update(schema.gatheringResponseTable)
                    .set({ moderation: null })
                    .where(
                        eq(
                            schema.gatheringResponseTable.conversationId,
                            source.id,
                        ),
                    );
            }
            if (sourceType === "polis") {
                const version = schema.opinionContentTable;
                const [before] = await db
                    .select()
                    .from(version)
                    .where(eq(version.publicId, item.sourceVersion));
                const [after] = await db
                    .insert(version)
                    .values({
                        opinionId: before.opinionId,
                        conversationContentId: before.conversationContentId,
                        content: "New wording",
                    })
                    .returning({ id: version.id });
                const root = schema.opinionTable;
                const useVersion = (id: number) =>
                    db
                        .update(root)
                        .set({ currentContentId: id })
                        .where(eq(root.id, before.opinionId));
                await useVersion(after.id);
                expect((await publish()).statusCode).toBe(409);
                await useVersion(before.id);
            }
            if (method === "qv") {
                // Fail the final draft write, after the target, origins and source close were written.
                const before = await db.$count(schema.conversationTable);
                await client`ALTER TABLE conversation_draft ADD CONSTRAINT test_publication_failure CHECK (published_at IS NULL) NOT VALID`;
                try {
                    expect((await publish()).statusCode).toBe(500);
                    expect(await db.$count(schema.conversationTable)).toBe(
                        before,
                    );
                    expect(
                        await db.$count(
                            schema.conversationLinkTable,
                            eq(
                                schema.conversationLinkTable
                                    .sourceConversationId,
                                source.id,
                            ),
                        ),
                    ).toBe(0);
                    expect(
                        (
                            await db
                                .select({
                                    closed: schema.conversationTable.isClosed,
                                })
                                .from(schema.conversationTable)
                                .where(
                                    eq(schema.conversationTable.id, source.id),
                                )
                        ).at(0)?.closed,
                    ).toBe(false);
                } finally {
                    await client`ALTER TABLE conversation_draft DROP CONSTRAINT test_publication_failure`;
                }
            }
            if (sourceType === "polis")
                publicationVoteBuffer.flush.mockRejectedValueOnce(
                    new Error("Vote buffer unavailable"),
                );
            const [first, second] = await Promise.all([publish(), publish()]);
            const published = Dto.publishConversationDraftResponse.parse(
                first.json(),
            );
            expect(second.json()).toEqual(published);
            if (!published.success) throw new Error("Publication failed");
            const link = schema.conversationLinkTable;
            const [stored] = await db
                .select()
                .from(link)
                .where(eq(link.sourceConversationId, source.id));
            expect(stored).toMatchObject({
                sourceTypeAtPublish: sourceType,
                sourceTitleAtPublish: "Source title",
            });
            const root = schema.rankingItemTable,
                version = schema.rankingItemContentTable,
                origin = schema.rankingItemOriginTable;
            const items = await db
                .select({
                    content: version.content,
                    kind: version.originKind,
                    responseVersion:
                        schema.gatheringResponseContentTable.publicId,
                    opinionVersion: schema.opinionContentTable.publicId,
                })
                .from(root)
                .innerJoin(version, eq(version.id, root.currentContentId))
                .leftJoin(origin, eq(origin.rankingItemId, root.id))
                .leftJoin(
                    schema.gatheringResponseContentTable,
                    eq(
                        schema.gatheringResponseContentTable.id,
                        origin.gatheringResponseContentId,
                    ),
                )
                .leftJoin(
                    schema.opinionContentTable,
                    eq(schema.opinionContentTable.id, origin.opinionContentId),
                )
                .where(eq(root.conversationId, stored.targetConversationId))
                .orderBy(root.id);
            expect(items).toEqual([
                {
                    content: adapted ? "Adapted" : item.content,
                    kind: adapted ? "adaptation" : "copy",
                    responseVersion:
                        sourceType === "gathering" ? item.sourceVersion : null,
                    opinionVersion:
                        sourceType === "polis" ? item.sourceVersion : null,
                },
                ...manual.map((content) => ({
                    content,
                    kind: null,
                    responseVersion: null,
                    opinionVersion: null,
                })),
            ]);
            const sourceState = async () =>
                (
                    await db
                        .select({
                            closed: schema.conversationTable.isClosed,
                            finalizedAt:
                                schema.conversationTable.closedFinalizedAt,
                            drained: schema.conversationTable.voteBufferDrained,
                        })
                        .from(schema.conversationTable)
                        .where(eq(schema.conversationTable.id, source.id))
                )[0];
            const state = await sourceState();
            expect(state.closed).toBe(close);
            if (close) {
                if (sourceType === "gathering")
                    expect(state.finalizedAt).toBeInstanceOf(Date);
                else expect(state.drained).toBe(false);
                await openConversation({
                    db,
                    conversationSlugId: sourceSlug,
                    valkey: undefined,
                });
            }
            expect((await publish()).json()).toEqual(published);
            const notice = schema.notificationTable;
            expect(
                await db
                    .select({ userId: notice.userId })
                    .from(notice)
                    .where(eq(notice.followUpConversationId, stored.targetConversationId)),
            ).toEqual(expectedRecipients);
            expect((await sourceState()).closed).toBe(false);
            const fresh = Dto.conversationDraft.parse(
                (
                    await duplicate({
                        userId,
                        projectSlug,
                        conversationSlugId: published.conversationSlugId,
                    })
                ).json(),
            );
            expect(fresh.linkedConversation).toBeUndefined();
            expect(fresh.linkedPrioritizingItems).toBeUndefined();
            expect(fresh.content).toMatchObject(
                method === "qv"
                    ? {
                          prioritizationType: "qv",
                          seedStatements: items.map(({ content }) => ({
                              content,
                          })),
                      }
                    : {
                          comparisonMethod: method,
                          seedOpinionList: items.map((row) => row.content),
                          allowParticipantStatements: false,
                      },
            );
            expect(fresh.content).not.toHaveProperty("languageSettingsSource");
            expect(fresh.content).not.toHaveProperty("multilingualSetting");
            const independent = Dto.publishConversationDraftResponse.parse(
                (
                    await post({
                        action: "publish",
                        userId,
                        payload: { draftId: fresh.id, expectedRevision: 0 },
                    })
                ).json(),
            );
            if (!independent.success)
                throw new Error("Duplicated draft did not publish");
            // A duplicate retains the displayed documents, not the credit.
            for (const target of [published, independent]) {
                const { conversationSlugId } = target;
                const linkedGathering =
                    target === published && sourceType === "gathering";
                const preview = await readPublishedPreviewContext({
                    db,
                    userId,
                    conversationSlugId,
                    displayLanguage: "en",
                    baseImageServiceUrl: "https://images.example.com",
                    mediaOrigin: "https://api.example.com",
                });
                expect(
                    Dto.publishedPreviewContext.parse(preview).linkedGathering,
                ).toBe(linkedGathering);
                const displayPreferences: RankingItemDisplayPreferences = {
                    displayLanguage: "en",
                    targetLanguage: "en",
                    spokenLanguages: ["en"],
                    translationAllowed: false,
                };
                if (method === "qv") {
                    const ballot = await loadQvSession({
                        db,
                        conversationSlugId,
                        ballot: { conversationSlugId },
                        didWrite: undefined,
                        now: new Date(),
                        displayPreferences,
                    });
                    expect(
                        Dto.qvBallotReadResponse.parse(ballot).linkedGathering,
                    ).toBe(linkedGathering);
                } else {
                    const ballot = Dto.comparisonBallot.parse(
                        await readComparisonBallot({
                            db,
                            baseImageServiceUrl: "https://images.example.com",
                            mediaOrigin: "https://api.example.com",
                            request: { conversationSlugId },
                            userId,
                            displayPreferences,
                        }),
                    );
                    expect(ballot.linkedGathering).toBe(linkedGathering);
                    expect(
                        ballot.items.map(({ identity }) => identity.kind),
                    ).toEqual(
                        target === published
                            ? ["linked", "configured"]
                            : ["seed", "seed"],
                    );
                    expect(ballot.items.some(({ mine }) => mine)).toBe(false);
                }
            }
            const [newTarget] = await db
                .select({ id: schema.conversationTable.id })
                .from(schema.conversationTable)
                .where(
                    eq(
                        schema.conversationTable.slugId,
                        independent.conversationSlugId,
                    ),
                );
            expect(
                await db.$count(
                    link,
                    eq(link.targetConversationId, newTarget.id),
                ),
            ).toBe(0);
            expect(
                await db
                    .select({ kind: version.originKind })
                    .from(root)
                    .innerJoin(version, eq(version.id, root.currentContentId))
                    .where(eq(root.conversationId, newTarget.id)),
            ).toEqual(items.map(() => ({ kind: null })));
            expect(
                await db.$count(link, eq(link.sourceConversationId, source.id)),
            ).toBe(1);
        },
    );

    it("reauthorizes the Mapping picker before serving another page or checking its cursor", async () => {
        const { userId, createDraft, organizationId } = await project();
        const source = await conversationWrite.create({
            userId,
            displayLanguage: "en",
            request: Dto.createNewConversationRequest.parse({
                conversationType: "polis",
                conversationTitle: "Mapping source",
                seedOpinionList: ["First", "Second"],
                ...sourceDefaults,
            }),
        });
        if (!source.success)
            throw new Error(
                `Mapping source publication failed: ${source.failure.reason}`,
            );
        const target = await createDraft("prioritizing");
        const manager = await createManager(organizationId);
        const list = (draftId: string, userId: string, after?: object) =>
            post({
                action: "list-linked-mapping-opinions",
                userId,
                payload: {
                    draftId,
                    sourceConversationSlugId: source.conversationSlugId,
                    after,
                    limit: 1,
                },
            });
        const { next } = Dto.listLinkedMappingOpinionsResponse.parse(
            (await list(target.id, manager)).json(),
        );
        if (!next) throw new Error("Missing Mapping cursor");
        expect(next.candidateId).toBeNull();
        const last = Dto.listLinkedMappingOpinionsResponse.parse(
            (await list(target.id, manager, next)).json(),
        );
        expect(last.opinions).toHaveLength(1);
        expect(last.next).toBeUndefined();
        const stale = { ...next, candidateId: 1 };
        expect((await list(target.id, manager, stale)).statusCode).toBe(409);
        await setOrganizationMembershipRole({
            db,
            userId: manager,
            organizationId,
            role: "moderator",
        });
        expect((await list(target.id, manager, stale)).statusCode).toBe(404);
        const other = await project();
        const elsewhere = await other.createDraft("prioritizing");
        expect((await list(elsewhere.id, other.userId)).statusCode).toBe(404);
        const incompatible = await createDraft("polis");
        expect((await list(incompatible.id, userId)).statusCode).toBe(404);
    });

    it("lists only compatible published sources in the managed draft's project", async () => {
        const { userId, createDraft } = await project();
        const target = await createDraft("prioritizing");
        const list = (draftId: string, beforeId?: number) =>
            post({
                action: "list-linked-conversations",
                userId,
                payload: { draftId, beforeId, limit: 1 },
            });
        expect((await list(target.id)).json()).toEqual({ conversations: [] });
        for (const content of [
            {
                conversationType: "gathering",
                conversationTitle: "Private responses",
                gathering: {
                    gatheringMode: "new",
                    responseVisibility: "facilitators",
                    responseFormat: [
                        {
                            fieldId: randomUUID(),
                            label: "Idea",
                            required: true,
                            characterLimit: 100,
                        },
                    ],
                },
            },
            { conversationType: "polis", conversationTitle: "Mapping" },
        ]) {
            const published = await conversationWrite.create({
                userId,
                displayLanguage: "en",
                request: Dto.createNewConversationRequest.parse({
                    ...sourceDefaults,
                    seedOpinionList: [],
                    ...content,
                }),
            });
            if (!published.success)
                throw new Error(
                    `Source publication failed: ${published.failure.reason}`,
                );
            if (content.conversationType === "polis")
                await db
                    .update(schema.conversationTable)
                    .set({ isClosed: true })
                    .where(
                        eq(
                            schema.conversationTable.slugId,
                            published.conversationSlugId,
                        ),
                    );
        }
        const mappingPage = Dto.listLinkedConversationsResponse.parse(
            (await list(target.id)).json(),
        );
        expect(mappingPage.conversations).toMatchObject([
            { conversationType: "polis", isClosed: true },
        ]);
        expect(mappingPage.nextBeforeId).toBeDefined();
        const gatheringPage = Dto.listLinkedConversationsResponse.parse(
            (await list(target.id, mappingPage.nextBeforeId)).json(),
        );
        expect(gatheringPage.nextBeforeId).toBeUndefined();
        expect(gatheringPage).toMatchObject({
            conversations: [
                {
                    conversationType: "gathering",
                    conversationTitle: "Private responses",
                    isClosed: false,
                },
            ],
        });
        for (const type of ["polis", "gathering"] as const)
            expect((await list((await createDraft(type)).id)).json()).toEqual(
                gatheringPage,
            );
        const other = await project();
        expect(
            (
                await post({
                    action: "list-linked-conversations",
                    userId: other.userId,
                    payload: { draftId: target.id },
                })
            ).statusCode,
        ).toBe(404);
        const otherDraft = await other.createDraft("prioritizing");
        expect(
            (
                await post({
                    action: "list-linked-conversations",
                    userId: other.userId,
                    payload: { draftId: otherDraft.id },
                })
            ).json(),
        ).toEqual({ conversations: [] });
    });

    it("pages eligible private Gathering responses with exact versions only for a compatible managed draft", async () => {
        const { userId, createDraft, organizationId } = await project();
        const other = await project();
        const fieldId = randomUUID();
        const detailFieldId = randomUUID();
        const responseFormat = [
            { fieldId, label: "Idea", required: true, characterLimit: 100 },
            {
                fieldId: detailFieldId,
                label: "Details",
                required: false,
                characterLimit: 100,
            },
        ];
        const source = await conversationWrite.create({
            userId,
            displayLanguage: "en",
            request: Dto.createNewConversationRequest.parse({
                conversationTitle: "Private source",
                conversationType: "gathering",
                ...sourceDefaults,
                gathering: {
                    gatheringMode: "new",
                    responseVisibility: "facilitators",
                    responseFormat,
                },
            }),
        });
        if (!source.success) throw new Error("Missing Gathering source");
        await addResponses({
            slug: source.conversationSlugId,
            values: ["First", "Second", "Hidden"].map(value => [value, `${value} details`]),
        });
        const versions = await db
            .select({
                responseSlugId: schema.gatheringResponseTable.slugId,
                sourceVersion: schema.gatheringResponseContentTable.publicId,
                value: schema.gatheringAnswerTable.value,
                fieldId: schema.gatheringAnswerTable.fieldId,
            })
            .from(schema.gatheringResponseTable)
            .innerJoin(
                schema.conversationTable,
                eq(
                    schema.conversationTable.id,
                    schema.gatheringResponseTable.conversationId,
                ),
            )
            .innerJoin(
                schema.gatheringResponseContentTable,
                eq(
                    schema.gatheringResponseContentTable.id,
                    schema.gatheringResponseTable.currentContentId,
                ),
            )
            .innerJoin(
                schema.gatheringAnswerTable,
                eq(
                    schema.gatheringAnswerTable.contentId,
                    schema.gatheringResponseContentTable.id,
                ),
            )
            .where(
                eq(schema.conversationTable.slugId, source.conversationSlugId),
            );
        const hidden = versions.find((v) => v.value === "Hidden");
        if (!hidden) throw new Error("Missing response to moderate");
        await db
            .update(schema.gatheringResponseTable)
            .set({ moderation: "hide" })
            .where(
                eq(schema.gatheringResponseTable.slugId, hidden.responseSlugId),
            );
        const target = await createDraft("prioritizing");
        const list = (draftId: string, viewer: string, beforeId?: number) =>
            post({
                action: "list-linked-gathering-responses",
                userId: viewer,
                payload: {
                    draftId,
                    sourceConversationSlugId: source.conversationSlugId,
                    limit: 1,
                    beforeId,
                },
            });
        const first = Dto.listLinkedGatheringResponsesResponse.parse(
            (await list(target.id, userId)).json(),
        );
        expect(first.responseFormat.map((field) => field.label)).toEqual([
            "Idea",
            "Details",
        ]);
        expect(first.nextBeforeId).toBeDefined();
        const last = Dto.listLinkedGatheringResponsesResponse.parse(
            (await list(target.id, userId, first.nextBeforeId)).json(),
        );
        expect(last.nextBeforeId).toBeUndefined();
        expect([...first.responses, ...last.responses]).toEqual(
            ["Second", "First"].map((value) => {
                const row = versions.find((version) => version.value === value);
                const detail = versions.find(
                    (version) => version.value === `${value} details`,
                );
                if (!row || !detail)
                    throw new Error("Missing published response");
                return {
                    responseSlugId: row.responseSlugId,
                    sourceVersion: row.sourceVersion,
                    answers: [
                        { fieldId: row.fieldId, value },
                        { fieldId: detail.fieldId, value: detail.value },
                    ],
                };
            }),
        );
        expect((await list(target.id, userId, 2_147_483_648)).statusCode).toBe(
            400,
        );
        const manager = await createManager(organizationId);
        expect((await list(target.id, manager)).json()).toEqual(first);
        await setOrganizationMembershipRole({
            db,
            userId: manager,
            organizationId,
            role: "moderator",
        });
        expect(
            (await list(target.id, manager, first.nextBeforeId)).statusCode,
        ).toBe(404);
        expect((await list(target.id, other.userId)).statusCode).toBe(404);
        const elsewhere = await other.createDraft("polis");
        expect((await list(elsewhere.id, other.userId)).statusCode).toBe(404);
        const incompatible = await createDraft("gathering");
        expect((await list(incompatible.id, userId)).statusCode).toBe(404);
        await post({
            action: "discard",
            userId,
            payload: { draftId: target.id, expectedRevision: target.revision },
        });
        expect((await list(target.id, userId)).statusCode).toBe(404);
    });

    it("confirms only the saving actor's original revision while they retain access", async () => {
        const { userId, organizationId, projectSlugId } =
            await project();
        const colleague = await createManager(organizationId);
        const first = randomBytes(5).toString("base64url");
        const other = randomBytes(5).toString("base64url");
        for (const draftSlugId of [first, other]) {
            const created = await post({
                action: "mapping/create",
                userId,
                payload: {
                    projectSlugId,
                    draftSlugId,
                    conversationTitle: "Original",
                },
            });
            expect(created.statusCode).toBe(200);
        }
        const reference = { draftSlugId: first, saveId: randomUUID() };
        const outcome = (payload: typeof reference) =>
            post({ action: "save/outcome", userId, payload });
        const edit = {
            draftSlugId: first,
            expectedRevision: 0,
            change: { kind: "title", conversationTitle: "Saved" },
        };
        const write = (payload: object) =>
            post({ action: "mapping/save", userId, payload });
        expect((await write(edit)).statusCode).toBe(400);
        expect((await write({ ...edit, saveId: "invalid" })).statusCode).toBe(
            400,
        );
        expect(
            (await post({ action: "save/outcome", payload: reference }))
                .statusCode,
        ).toBe(401);
        expect((await outcome(reference)).json()).toEqual({ saved: false });
        expect((await write({ ...edit, ...reference })).statusCode).toBe(200);
        const later = { draftSlugId: first, saveId: randomUUID() };
        const update = { expectedRevision: 1, settings: { isIndexed: false } };
        const settings = await post({
            action: "settings/save",
            userId,
            payload: { ...later, ...update },
        });
        expect(settings.json()).toEqual({ revision: 2 });
        expect((await outcome(later)).json()).toEqual({
            saved: true,
            revision: 2,
        });
        const confirmed = await outcome(reference);
        expect(confirmed.headers["cache-control"]).toBe("no-store");
        expect(confirmed.json()).toEqual({ saved: true, revision: 1 });
        const wrongActor = await post({
            action: "save/outcome",
            userId: colleague,
            payload: reference,
        });
        expect(wrongActor.json()).toEqual({ saved: false });
        const wrongDraft = { ...reference, draftSlugId: other };
        expect((await outcome(wrongDraft)).json()).toEqual({ saved: false });

        // Both saves have a current revision: only the receipt can reject them.
        const duplicate = await post({
            action: "settings/save",
            userId: colleague,
            payload: {
                ...reference,
                expectedRevision: 2,
                settings: { isIndexed: true },
            },
        });
        expect(duplicate.statusCode).toBe(409);
        expect((await write({ ...edit, ...wrongDraft })).statusCode).toBe(409);
        const read = async (draftSlugId: string) =>
            (
                await post({
                    action: "mapping/resolve",
                    userId,
                    payload: { draftSlugId },
                })
            ).json();
        expect(await read(first)).toMatchObject({
            draft: { revision: 2 },
            settings: { isIndexed: false },
        });
        expect(await read(other)).toMatchObject({
            draft: { revision: 0, conversationTitle: "Original" },
        });
        const stale = { draftSlugId: first, saveId: randomUUID() };
        expect((await write({ ...edit, ...stale })).statusCode).toBe(409);
        expect((await outcome(stale)).json()).toEqual({ saved: false });
        await setOrganizationMembershipRole({
            db,
            organizationId,
            userId: colleague,
            role: "admin",
        });
        await setOrganizationMembershipRole({
            db,
            organizationId,
            userId,
            role: "moderator",
        });
        expect((await outcome(reference)).statusCode).toBe(404);
    });

    it("commits Mapping description, seeds and settings as one revision or none", async () => {
        const { userId, projectSlugId, organizationId } =
            await project();
        const colleague = await createManager(organizationId);
        const draftSlugId = randomBytes(5).toString("base64url");
        const bookmark = { draftSlugId };
        const title = { kind: "title", conversationTitle: "Original" };
        expect(
            (
                await post({
                    action: "mapping/create",
                    userId,
                    payload: {
                        projectSlugId,
                        draftSlugId,
                        conversationTitle: title.conversationTitle,
                    },
                })
            ).statusCode,
        ).toBe(200);
        const read = async () =>
            (
                await post({
                    action: "mapping/resolve",
                    userId,
                    payload: bookmark,
                })
            ).json();
        const write = (payload: object) =>
            post({
                action: "mapping/save",
                userId,
                payload: { ...bookmark, saveId: randomUUID(), ...payload },
            });
        const first = {
            draftSeedSlugId: randomBytes(16).toString("base64url"),
            content: "<p>Library</p>",
        };
        const second = {
            draftSeedSlugId: randomBytes(16).toString("base64url"),
            content: "<p>School</p>",
        };
        const seeds = [first, second].map((seed) => ({
            kind: "seedOpinion",
            ...seed,
        }));
        const settings = {
            isIndexed: false,
            preModerationEnabledOverride: true,
        };
        const batch = {
            kind: "batch",
            conversationTitle: "Community",
            votingPresentation: "one_at_a_time",
            allowParticipantStatements: false,
            aiLabelingEnabled: false,
            preferredOpinionGroupCount: 3,
            communityResultsVisibility: "facilitators_only",
            conversationBody:
                '<p onclick="ignore()"> Local <strong>priorities</strong> </p><script>ignore()</script>',
            seeds,
        };
        const invalid = [
            { change: title },
            {
                expectedRevision: 0,
                change: { kind: "title", conversationBody: "No title" },
            },
            {
                expectedRevision: 0,
                change: { ...title, conversationBody: "&".repeat(5000) },
            },
            { expectedRevision: 0, change: { kind: "batch", seeds: [] } },
            {
                expectedRevision: 0,
                change: { ...title, preModerationEnabledOverride: null },
                settings,
            },
            {
                expectedRevision: 0,
                change: {
                    ...batch,
                    seeds: [
                        ...seeds,
                        {
                            kind: "removeSeedOpinion",
                            draftSeedSlugId: first.draftSeedSlugId,
                        },
                    ],
                },
            },
            {
                expectedRevision: 0,
                change: {
                    ...batch,
                    seeds: [seeds[0], { ...seeds[1], content: "Library" }],
                },
                settings,
            },
            {
                expectedRevision: 0,
                change: batch,
                settings: {
                    ...settings,
                    conversationEmailUpdateEnabledOverride: true,
                },
            },
        ];
        const initial = await read();
        for (const payload of invalid)
            expect((await write(payload)).statusCode).toBe(400);
        expect(await read()).toEqual(initial);

        const result = await write({
            expectedRevision: 0,
            change: batch,
            settings,
        });
        expect(result.statusCode).toBe(200);
        const draft = {
            draftSlugId,
            projectSlugId,
            revision: 1,
            conversationTitle: "Community",
            conversationBody: "<p>Local <strong>priorities</strong></p>",
            votingPresentation: "one_at_a_time",
            allowParticipantStatements: false,
            communityResultsVisibility: "facilitators_only",
            aiLabelingEnabled: false,
            preferredOpinionGroupCount: 3,
            preModerationEnabledOverride: true,
            seedOpinions: [first, second],
        };
        expect(result.json()).toEqual(draft);
        expect(await read()).toMatchObject({ draft, settings });
        const renamed = await write({ expectedRevision: 1, change: title });
        expect(renamed.json()).toEqual({
            ...draft,
            revision: 2,
            conversationTitle: "Original",
        });
        const cleared = await write({
            expectedRevision: 2,
            change: {
                ...title,
                conversationBody: null,
                preModerationEnabledOverride: false,
            },
        });
        expect(cleared.json()).not.toHaveProperty("conversationBody");
        const afterClear = await read();
        expect(afterClear).toMatchObject({
            draft: { revision: 3, preModerationEnabledOverride: false },
        });
        expect(afterClear).not.toHaveProperty("draft.conversationBody");

        const replace = {
            change: {
                kind: "batch",
                seeds: [
                    { ...seeds[1], content: first.content },
                    {
                        kind: "removeSeedOpinion",
                        draftSeedSlugId: first.draftSeedSlugId,
                    },
                ],
            },
            settings: { isIndexed: true },
            expectedRevision: 3,
        };
        const competing = await Promise.all(
            [userId, colleague].map((actor) =>
                post({
                    action: "mapping/save",
                    userId: actor,
                    payload: { ...bookmark, saveId: randomUUID(), ...replace },
                }),
            ),
        );
        expect(competing.map((response) => response.statusCode).sort()).toEqual(
            [200, 409],
        );
        expect(
            (await write({ expectedRevision: 3, change: batch, settings }))
                .statusCode,
        ).toBe(409);
        expect(await read()).toMatchObject({
            draft: {
                revision: 4,
                seedOpinions: [{ ...second, content: first.content }],
            },
            settings: { isIndexed: true, preModerationEnabledOverride: false },
        });
    });

    it("edits one original Mapping seed by bookmark without replacing the rest of a shared draft", async () => {
        const { userId, projectSlugId, organizationId } = await project();
        const bookmark = { draftSlugId: "map_001" };
        const payload = {
            projectSlugId,
            ...bookmark,
            conversationTitle: "Untitled activity",
        };
        const create = () =>
            post({ action: "mapping/create", userId, payload });
        expect((await create()).json()).toEqual(bookmark);
        expect((await create()).statusCode).toBe(409);
        const collaborator = await createUser();
        const resolve = () =>
            post({
                action: "mapping/resolve",
                userId: collaborator,
                payload: bookmark,
            });
        const preview = (userId?: string) =>
            post({ action: "mapping/preview", userId, payload: bookmark });
        expect((await resolve()).json()).toEqual({ kind: "unavailable" });
        expect((await preview()).statusCode).toBe(401);
        expect((await preview(collaborator)).json()).toEqual({
            kind: "unavailable",
        });
        await setOrganizationMembershipRole({
            db,
            userId: collaborator,
            organizationId,
            role: "manager",
        });
        const initial = {
            conversationTitle: "Le conseil",
            conversationBody: "<p>Réunion de quartier</p>",
            seedOpinionList: ["<p>First</p>", "<p>Second</p>"],
            votingPresentation: "one_at_a_time",
            allowParticipantStatements: false,
            participationModeSettingsSource: "conversation_override",
            participationMode: "email_verification",
        };
        await db
            .update(schema.conversationDraftTable)
            .set({ content: initial, revision: 8 })
            .where(
                eq(schema.conversationDraftTable.slugId, bookmark.draftSlugId),
            );
        const practice = await preview(collaborator);
        expect(practice.statusCode).toBe(200);
        expect(practice.headers["cache-control"]).toBe("no-store");
        expect(practice.json()).toMatchObject({
            kind: "draft",
            revision: 8,
            conversationTitle: "Le conseil",
            conversationBody: "<p>Réunion de quartier</p>",
            seedOpinions: ["<p>First</p>", "<p>Second</p>"],
            participationMode: "email_verification",
            votingPresentation: "one_at_a_time",
            allowParticipantStatements: false,
        });
        expect(practice.json()).not.toHaveProperty("projectSlugId");
        const opening = Dto.resolveMappingDraftResponse.parse((await resolve()).json());
        if (opening.kind !== "draft") throw Error("Saved draft did not resolve");
        const [first, second] = opening.draft.seedOpinions;
        const save = ({ content, expectedRevision }: { content: string; expectedRevision: number }) =>
            post({
                action: "mapping/save",
                userId: collaborator,
                payload: {
                    ...bookmark,
                    saveId: randomUUID(),
                    expectedRevision,
                    change: {
                        kind: "seedOpinion",
                        draftSeedSlugId: first.draftSeedSlugId,
                        content,
                    },
                },
            });
        expect((await save({ expectedRevision: opening.draft.revision, content: "<p>Edited</p>" })).json()).toEqual({
            projectSlugId,
            ...bookmark,
            revision: 9,
            votingPresentation: "one_at_a_time",
            allowParticipantStatements: false,
            communityResultsVisibility: "everyone",
            aiLabelingEnabled: true,
            preferredOpinionGroupCount: null,
            conversationTitle: initial.conversationTitle,
            conversationBody: initial.conversationBody,
            seedOpinions: [{ ...first, content: "<p>Edited</p>" }, second],
        });
        expect((await save({ expectedRevision: 9, content: "<p>Later edit</p>" })).statusCode).toBe(200);
        expect((await resolve()).json()).toMatchObject({
            kind: "draft",
            draft: {
                revision: 10,
                conversationTitle: initial.conversationTitle,
            },
        });
        const [stored] = await db
            .select({ id: schema.conversationDraftTable.id, content: schema.conversationDraftTable.content })
            .from(schema.conversationDraftTable)
            .where(
                eq(schema.conversationDraftTable.slugId, bookmark.draftSlugId),
            );
        expect(stored.content).toEqual({
            ...initial,
            seedOpinionList: ["<p>Later edit</p>", "<p>Second</p>"],
            draftSeedSlugIds: [first.draftSeedSlugId, second.draftSeedSlugId],
        });
        const removed = await post({
            action: "save",
            userId,
            payload: {
                draftId: stored.id,
                expectedRevision: 10,
                content: { ...initial, conversationType: "polis", seedOpinionList: [second.content] },
            },
        });
        expect(removed.statusCode).toBe(200);
        expect((await save({ expectedRevision: 10, content: "<p>Stale edit</p>" })).statusCode).toBe(409);
        expect((await resolve()).json()).toMatchObject({
            kind: "draft",
            draft: {
                revision: 11,
                seedOpinions: [second],
            },
        });
        const remove = ({ draftSeedSlugId, expectedRevision }: { draftSeedSlugId: string; expectedRevision: number }) =>
            post({
                action: "mapping/save",
                userId,
                payload: { ...bookmark, saveId: randomUUID(), expectedRevision, change: { kind: "removeSeedOpinion", draftSeedSlugId } },
            });
        expect((await remove({ expectedRevision: 11, draftSeedSlugId: first.draftSeedSlugId })).json()).toMatchObject({ seedOpinions: [second] });
        expect((await remove({ expectedRevision: 12, draftSeedSlugId: second.draftSeedSlugId })).json()).toMatchObject({ seedOpinions: [] });
        expect((await resolve()).json()).toMatchObject({ kind: "draft", draft: { seedOpinions: [] } });
        await setOrganizationMembershipRole({
            db,
            userId: collaborator,
            organizationId,
            role: "moderator",
        });
        expect((await save({ expectedRevision: 13, content: "<p>Denied</p>" })).statusCode).toBe(404);
        expect((await resolve()).json()).toEqual({ kind: "unavailable" });
    });

    it("shares saved setup only with current facilitators and does not create live activity", async () => {
        const { userId, projectSlug, projectId, organizationId } =
            await project();
        const collaborator = await createUser();
        const payload = { projectSlug, conversationType: "prioritizing" };
        const unauthorized = await server.inject({
            method: "POST",
            url: "/api/v1/conversation/draft/save",
            headers: { "content-type": "application/json" },
            payload: "{ invalid JSON",
        });
        expect(unauthorized.statusCode).toBe(401);
        expect(unauthorized.headers["cache-control"]).toBe("no-store");
        expect((await post({ action: "create", payload })).statusCode).toBe(
            401,
        );
        const created = await post({ action: "create", userId, payload });
        expect(created.statusCode).toBe(200);
        expect(created.headers["cache-control"]).toBe("no-store");
        const draft = Dto.conversationDraft.parse(created.json());
        const lookup = { draftId: draft.id };
        const savePayload = {
            ...lookup,
            expectedRevision: draft.revision,
            content: {
                conversationType: "prioritizing",
                prioritizationType: "qv",
                conversationTitle: "Incomplete QV",
                conversationBody: "<p>Draft <script>alert(1)</script>body</p>",
                seedStatements: [{ content: "" }],
            },
        };
        const saved = await post({
            action: "save",
            userId,
            payload: savePayload,
        });
        expect(saved.statusCode).toBe(200);
        const updated = Dto.conversationDraft.parse(saved.json());
        expect(updated.content.conversationBody).toBe("<p>Draft body</p>");
        const incorrectOverride = await post({
            action: "save",
            userId,
            payload: {
                ...savePayload,
                expectedRevision: updated.revision,
                content: { ...savePayload.content, participationMode: "guest" },
            },
        });
        expect(incorrectOverride.statusCode).toBe(400);
        expect(
            (await post({ action: "save", userId, payload: savePayload }))
                .statusCode,
        ).toBe(409);

        await setOrganizationMembershipRole({
            db,
            userId: collaborator,
            organizationId,
            role: "manager",
        });
        const reopened = await post({
            action: "get",
            userId: collaborator,
            payload: lookup,
        });
        expect(reopened.statusCode).toBe(200);
        expect(reopened.json()).toEqual(saved.json());
        await setOrganizationMembershipRole({
            db,
            userId: collaborator,
            organizationId,
            role: "moderator",
        });
        expect(
            (
                await post({
                    action: "get",
                    userId: collaborator,
                    payload: lookup,
                })
            ).statusCode,
        ).toBe(404);

        const mutation = { ...lookup, expectedRevision: updated.revision };
        const invalid = await post({
            action: "publish",
            userId,
            payload: mutation,
        });
        expect(invalid.json()).toMatchObject({
            success: false,
            failure: { target: "draft" },
        });
        expect(
            await db.$count(schema.conversationTable, eq(schema.conversationTable.projectId, projectId)),
        ).toBe(0);
        expect(
            (await post({ action: "discard", userId, payload: mutation }))
                .statusCode,
        ).toBe(200);
        expect(
            (await post({ action: "get", userId, payload: lookup })).statusCode,
        ).toBe(404);
        expect(
            (
                await post({ action: "list", userId, payload: { projectSlug } })
            ).json(),
        ).toEqual({ drafts: [] });
    });

    it("requires another review if a save commits before publishing claims the draft", async () => {
        const { userId, projectId, projectSlugId, organizationId } = await project();
        const collaborator = await createManager(organizationId);
        const draftSlugId = randomBytes(5).toString("base64url");
        const draftSeedSlugId = randomBytes(16).toString("base64url");
        const bookmark = { draftSlugId };
        expect((await post({
            action: "mapping/create", userId,
            payload: { projectSlugId, ...bookmark, conversationTitle: "Original title" },
        })).statusCode).toBe(200);
        const saveSeed = ({ content, expectedRevision }: { content: string; expectedRevision: number }) => post({
            action: "mapping/save", userId: collaborator,
            payload: { ...bookmark, saveId: randomUUID(), expectedRevision, change: { kind: "seedOpinion", draftSeedSlugId, content } },
        });
        expect((await saveSeed({ expectedRevision: 0, content: "<p>Before publication</p>" })).statusCode).toBe(200);
        const latestSeed = "<p>Saved during publication</p>";
        let preparations = 0;
        const service = createConversationDraftService({
            db,
            async createConversation(input) {
                if (++preparations === 1)
                    expect((await saveSeed({ expectedRevision: 1, content: latestSeed })).statusCode).toBe(200);
                return await conversationWrite.create(input);
            },
        });
        const publish = (expectedRevision: number) => service.publish({
            request: { ...bookmark, expectedRevision }, userId, displayLanguage: "en",
        });
        await expect(publish(1)).rejects.toMatchObject({statusCode: 409});
        const published = await publish(2);
        expect(published.success).toBe(true);
        expect(preparations).toBe(2);
        const opinions = await db.select({ content: schema.opinionContentTable.content })
            .from(schema.conversationTable)
            .innerJoin(schema.opinionTable, eq(schema.opinionTable.conversationId, schema.conversationTable.id))
            .innerJoin(schema.opinionContentTable, eq(schema.opinionContentTable.id, schema.opinionTable.currentContentId))
            .where(eq(schema.conversationTable.projectId, projectId));
        expect(opinions).toEqual([{ content: latestSeed }]);
    });

    it("publishes the latest Mapping draft once while legacy publishing still checks revisions", async () => {
        const { userId, projectSlug, projectId, organizationId } =
            await project();
        const collaborator = await createManager(organizationId);
        const service = createConversationDraftService({
            db,
            createConversation: conversationWrite.create,
        });
        const { draft, draftSlugId } = await service.createWithBookmark({
            userId,
            request: { projectSlug, conversationType: "polis" },
        });
        const resolve = (viewer: string) =>
            service.resolveBookmark({ userId: viewer, draftSlugId });
        expect(draftSlugId).toMatch(/^[A-Za-z0-9_-]{7}$/);
        expect(await resolve(collaborator)).toMatchObject({
            kind: "draft",
            draft: { id: draft.id },
        });
        const legacy = { userId: collaborator, projectSlug, draftId: draft.id };
        expect(await service.resolveBookmark(legacy)).toMatchObject({
            kind: "draft",
            draftSlugId,
        });
        expect(
            await service.resolveBookmark({
                ...legacy,
                projectSlug: "not-this-project",
            }),
        ).toEqual({ kind: "unavailable" });
        expect(await resolve(await createUser())).toEqual({
            kind: "unavailable",
        });
        const copy = await service.duplicateWithBookmark({
            userId,
            displayLanguage: "en",
            request: { projectSlug, draftId: draft.id },
        });
        expect(copy.draftSlugId).not.toBe(draftSlugId);
        await service.discard({
            userId,
            request: {
                draftId: copy.draft.id,
                expectedRevision: copy.draft.revision,
            },
        });
        expect(
            await service.resolveBookmark({
                userId,
                draftSlugId: copy.draftSlugId,
            }),
        ).toEqual({ kind: "unavailable" });
        const saved = await post({
            action: "save",
            userId,
            payload: {
                draftId: draft.id,
                expectedRevision: draft.revision,
                content: {
                    conversationType: "polis",
                    conversationTitle: "A new Mapping activity",
                    seedOpinionList: ["<p>First seed opinion</p>"],
                },
            },
        });
        const updated = Dto.conversationDraft.parse(saved.json());
        await db
            .update(schema.projectTable)
            .set({ participationMode: "email_verification" })
            .where(eq(schema.projectTable.id, projectId));
        broadcast.mockClear();
        const publishRequest = {
            action: "publish" as const,
            userId,
            payload: {
                draftId: updated.id,
                expectedRevision: updated.revision,
            },
        };
        const publishSavedMapping = () =>
            post({
                action: "mapping/publish",
                userId: collaborator,
                payload: { draftSlugId, expectedRevision: updated.revision },
            });
        expect((await post({
            ...publishRequest,
            payload: { draftId: draft.id, expectedRevision: draft.revision },
        })).statusCode).toBe(409);
        const responses = await Promise.all([
            publishSavedMapping(),
            post(publishRequest),
        ]);
        expect(responses.map((response) => response.statusCode)).toEqual([
            200, 200,
        ]);
        const [published, replay] = responses.map((response) =>
            Dto.publishConversationDraftResponse.parse(response.json()),
        );
        expect(replay).toEqual(published);
        expect(broadcast).toHaveBeenCalledTimes(1);
        expect(await service.resolveBookmark(legacy)).toMatchObject({
            kind: "published",
        });

        const rows = await db
            .select({
                id: schema.conversationTable.id,
                slug: schema.conversationTable.slugId,
                title: schema.conversationContentTable.title,
                participationMode: schema.conversationTable.participationMode,
                settingsSource:
                    schema.conversationTable.participationModeSettingsSource,
            })
            .from(schema.conversationTable)
            .innerJoin(
                schema.conversationContentTable,
                eq(
                    schema.conversationContentTable.id,
                    schema.conversationTable.currentContentId,
                ),
            )
            .where(eq(schema.conversationTable.projectId, projectId));
        expect(rows).toHaveLength(1);
        const [conversation] = rows;
        expect(conversation).toMatchObject({
            title: "A new Mapping activity",
            participationMode: "email_verification",
            settingsSource: "project_inherited",
        });
        expect(published).toEqual({
            success: true,
            conversationSlugId: conversation.slug,
        });
        const readBookmark = () =>
            post({
                action: "mapping/resolve",
                userId: collaborator,
                payload: { draftSlugId },
            });
        expect((await readBookmark()).json()).toEqual({
            kind: "published",
            conversationSlugId: conversation.slug,
        });
        await setOrganizationMembershipRole({
            db,
            organizationId,
            userId: collaborator,
            role: "moderator",
        });
        expect((await readBookmark()).json()).toEqual({ kind: "unavailable" });
        expect((await publishSavedMapping()).statusCode).toBe(
            404,
        );
        expect(broadcast).toHaveBeenCalledTimes(1);
        expect(
            await db.$count(schema.opinionTable, eq(schema.opinionTable.conversationId, conversation.id)),
        ).toBe(1);
        expect(
            (
                await post({ action: "list", userId, payload: { projectSlug } })
            ).json(),
        ).toEqual({ drafts: [] });
    });

    it("publishes one QV at the private bookmark and authorizes recovery", async () => {
        const { userId, projectId, projectSlugId } = await project();
        const draftSlugId = randomBytes(5).toString("base64url");
        const qv = (action: QvAction, payload: object, actor = userId) =>
            post({ action: `qv/${action}`, userId: actor, payload });
        const created = await qv("create", {
            projectSlugId,
            draftSlugId,
            conversationTitle: "Neighbourhood priorities",
        });
        expect(created.statusCode).toBe(200);
        const initial = Dto.resolveQvDraftResponse.parse(
            (await qv("resolve", { draftSlugId })).json(),
        );
        if (initial.kind !== "draft") throw Error("Missing QV draft");
        const owner = initial.publicationOwners.at(0);
        if (!owner) throw Error("Missing publication owner");
        const publish = {
            draftSlugId,
            expectedRevision: initial.draft.revision,
            organizationSlugId: owner.organizationSlugId,
        };
        expect((await qv("publish", publish)).json()).toMatchObject({ success: false });
        const saveId = randomUUID();
        const saved = Dto.qvDraftEditor.parse((await qv("save", {
            draftSlugId,
            saveId,
            expectedRevision: initial.draft.revision,
            change: {
                conversationTitle: "Neighbourhood priorities",
                allowOpposition: false,
                items: ["<p>Park access</p>", "<p>Safer crossing</p>"].map((content) => ({
                    kind: "save", draftSeedItemSlugId: randomBytes(16).toString("base64url"), content,
                })),
            },
        })).json());
        const settingsSaveId = randomUUID();
        const settings = await post({
            action: "settings/save",
            userId,
            payload: {
                draftSlugId,
                saveId: settingsSaveId,
                expectedRevision: saved.revision,
                settings: { participation: {
                    participationModeSettingsSource: "conversation_override",
                    participationMode: "email_verification",
                } },
            },
        });
        expect(settings.statusCode).toBe(200);
        const configured = Dto.resolveQvDraftResponse.parse(
            (await qv("resolve", { draftSlugId })).json(),
        );
        if (configured.kind !== "draft") throw Error("Missing QV draft");
        expect(configured.draft.change).toEqual(saved.change);
        expect(configured.participationMode).toBe("email_verification");
        expect((await qv("publish", publish)).statusCode).toBe(409);
        publish.expectedRevision = configured.draft.revision;
        const publications = await Promise.all([
            qv("publish", publish),
            qv("publish", publish),
        ]);
        const outcome = Dto.publishConversationDraftResponse.parse(publications[0].json());
        if (!outcome.success) throw Error("Publication failed");
        expect(publications[1].json()).toEqual(outcome);
        for (const [id, revision] of [[saveId, 1], [settingsSaveId, 2]] as const) {
            const confirmed = await post({
                action: "save/outcome",
                userId,
                payload: { draftSlugId, saveId: id },
            });
            expect(confirmed.json()).toEqual({ saved: true, revision });
        }
        expect((await qv("resolve", { draftSlugId })).json()).toEqual({
            kind: "published",
            conversationSlugId: outcome.conversationSlugId,
        });
        expect((await qv("resolve", { draftSlugId }, await createUser())).json())
            .toEqual({ kind: "unavailable" });
        expect(await db.$count(schema.conversationTable, eq(schema.conversationTable.projectId, projectId))).toBe(1);

        const scope = { db, userId, conversationSlugId: outcome.conversationSlugId };
        const setup = await readPublishedQvSetup(scope);
        if (!setup || setup === "other") throw Error("Missing QV Setup");
        expect(setup.allowOpposition).toBe(false);
        expect(setup.itemSet.items.map(({ content }) => content)).toEqual([
            "<p>Park access</p>",
            "<p>Safer crossing</p>",
        ]);
        const editContent = () => conversationWrite.savePublishedActivity({
            userId,
            request: {
                method: "qv",
                saveId: randomUUID(),
                conversationSlugId: outcome.conversationSlugId,
                setup: {
                    content: {
                        expectedSourceVersion: setup.sourceVersion,
                        conversationTitle: "Crossings and paths",
                        conversationBody: "<p>Updated description</p>",
                    },
                },
            },
        });
        await editContent();
        await expect(editContent()).rejects.toMatchObject({
            statusCode: 409,
        });
        expect(await readPublishedQvSetup(scope)).toMatchObject({
            conversationTitle: "Crossings and paths",
            conversationBody: "<p>Updated description</p>",
            itemSet: setup.itemSet,
        });
        const addItem = () => conversationWrite.savePublishedActivity({
            userId,
            request: {
                method: "qv",
                saveId: randomUUID(),
                conversationSlugId: outcome.conversationSlugId,
                setup: {
                    itemSet: {
                        expectedRevision: setup.itemSet.revision,
                        changes: [{ action: "add", content: { content: "<p>Third item</p>" } }],
                    },
                },
            },
        });
        await addItem();
        const changed = await readPublishedQvSetup(scope);
        if (!changed || changed === "other") throw Error("Missing QV Setup");
        expect(changed.itemSet.items.at(-1)?.content).toBe("<p>Third item</p>");

        const duplicateSlugId = randomBytes(5).toString("base64url");
        const duplicate = await qv("duplicate", {
            projectSlugId,
            draftSlugId: duplicateSlugId,
            source: { kind: "published", conversationSlugId: outcome.conversationSlugId },
        });
        expect(duplicate.json()).toEqual({ draftSlugId: duplicateSlugId });
        const copy = Dto.resolveQvDraftResponse.parse(
            (await qv("resolve", { draftSlugId: duplicateSlugId })).json(),
        );
        if (copy.kind !== "draft") throw Error("Missing QV copy");
        expect(copy.draft.change.seedItems).toHaveLength(3);
        expect(copy.draft.change.allowOpposition).toBe(false);
        expect((await qv("discard", {
            draftSlugId: duplicateSlugId, expectedRevision: copy.draft.revision,
        })).statusCode).toBe(200);
        expect((await qv("resolve", { draftSlugId: duplicateSlugId })).json()).toEqual({
            kind: "discarded", revision: copy.draft.revision + 1,
        });

        const lifecycle = { db, conversationSlugId: outcome.conversationSlugId, valkey: undefined };
        const voteBuffer = createVoteBufferMock();
        expect(await closeConversation({ ...lifecycle, voteBuffer })).toEqual({ success: true });
        await expect(addItem()).rejects.toMatchObject({
            statusCode: 409, message: "closed",
        });
        expect(await openConversation(lifecycle)).toEqual({ success: true });
        await expect(addItem()).rejects.toMatchObject({
            statusCode: 409, message: "version_conflict",
        });
    });

    it("reopens a QV draft and publishes the same sanitized document", async () => {
        const { userId, createDraft, projectId } = await project();
        const draft = await createDraft("prioritizing");
        const html = "<div><strong>First</strong></div><p><em>Second</em></p>";
        const saved = await post({
            action: "save",
            userId,
            payload: {
                draftId: draft.id,
                expectedRevision: draft.revision,
                content: {
                    conversationType: "prioritizing",
                    prioritizationType: "qv",
                    creditPricing: "quadratic",
                    conversationTitle: "Priorities",
                    seedStatements: [
                        { content: `${html}<script>ignored</script>` },
                    ],
                },
            },
        });
        expect(saved.statusCode).toBe(200);
        const updated = Dto.conversationDraft.parse(saved.json());
        expect(updated.content).toMatchObject({ seedStatements: [{ content: html }] });
        const legacy = {
            ...updated.content,
            seedStatements: [
                { title: "First", description: "<p><em>Second</em></p>" },
            ],
        };
        expect(
            (
                await post({
                    action: "save",
                    userId,
                    payload: {
                        draftId: draft.id,
                        expectedRevision: updated.revision,
                        content: legacy,
                    },
                })
            ).statusCode,
        ).toBe(400);
        // A draft already stored by the previous release remains publishable.
        await db
            .update(schema.conversationDraftTable)
            .set({ content: legacy })
            .where(eq(schema.conversationDraftTable.id, draft.id));
        const reopened = await post({
            action: "get",
            userId,
            payload: { draftId: draft.id },
        });
        expect(reopened.json()).toEqual(saved.json());
        const published = await post({
            action: "publish",
            userId,
            payload: {
                draftId: draft.id,
                expectedRevision: updated.revision,
            },
        });
        expect(published.json()).toMatchObject({ success: true });
        expect(
            await db
                .select({
                    html: schema.rankingItemContentTable.content,
                    text: schema.rankingItemContentTable.contentPlainText,
                    body: schema.rankingItemContentTable.body,
                })
                .from(schema.rankingItemContentTable)
                .innerJoin(
                    schema.rankingItemTable,
                    eq(
                        schema.rankingItemTable.currentContentId,
                        schema.rankingItemContentTable.id,
                    ),
                )
                .innerJoin(
                    schema.conversationTable,
                    eq(
                        schema.conversationTable.id,
                        schema.rankingItemTable.conversationId,
                    ),
                )
                .where(eq(schema.conversationTable.projectId, projectId)),
        ).toEqual([{ html, text: "First\n\nSecond", body: null }]);
    });

    it("keeps a QV draft saved in Svelte usable through the legacy draft routes", async () => {
        const { userId, projectSlugId } = await project();
        const draftSlugId = randomBytes(5).toString("base64url");
        const created = await post({
            action: "qv/create",
            userId,
            payload: { projectSlugId, draftSlugId, conversationTitle: "Town priorities" },
        });
        expect(created.statusCode).toBe(200);
        const change = {
            conversationTitle: "Town priorities",
            allowOpposition: false,
            seedItems: ["<p>Cycle lanes</p>", "<p>Library hours</p>"],
        };
        const saved = await post({
            action: "qv/save",
            userId,
            payload: { draftSlugId, saveId: randomUUID(), expectedRevision: 0, change: {
                conversationTitle: change.conversationTitle,
                allowOpposition: change.allowOpposition,
                items: change.seedItems.map((content) => ({
                    kind: "save", draftSeedItemSlugId: randomBytes(16).toString("base64url"), content,
                })),
            } },
        });
        expect(saved.statusCode).toBe(200);
        const [bookmark] = await db
            .select({ draftId: schema.conversationDraftTable.id })
            .from(schema.conversationDraftTable)
            .where(eq(schema.conversationDraftTable.slugId, draftSlugId));
        const reopened = await post({ action: "get", userId, payload: bookmark });
        expect(reopened.json()).toMatchObject({
            revision: 1,
            content: {
                creditPricing: "quadratic",
                allowOpposition: false,
                seedStatements: [{ content: "<p>Cycle lanes</p>" }, { content: "<p>Library hours</p>" }],
            },
        });
        const published = await post({
            action: "publish",
            userId,
            payload: { ...bookmark, expectedRevision: 1 },
        });
        expect(published.json()).toMatchObject({ success: true });
    });

    it.each(["pairwise", "bws", "qv"] as const)(
        "publishes every item from an 80-item %s draft",
        async (method) => {
            const { userId, createDraft, projectId } = await project();
            const draft = await createDraft("prioritizing");
            const documents = Array.from(
                { length: 80 },
                (_, index) => `<p>Proposal ${String(index + 1)}</p>`,
            );
            const saved = await post({
                action: "save",
                userId,
                payload: {
                    draftId: draft.id,
                    expectedRevision: draft.revision,
                    content: {
                        conversationTitle: "Priorities",
                        conversationType: "prioritizing",
                        ...(method === "qv"
                            ? {
                                  prioritizationType: "qv",
                                  creditPricing: "quadratic",
                                  seedStatements: documents.map((content) => ({
                                      content,
                                  })),
                              }
                            : {
                                  prioritizationType: "comparisons",
                                  comparisonMethod: method,
                                  seedOpinionList: documents,
                              }),
                    },
                },
            });
            expect(saved.statusCode).toBe(200);
            const published = await post({
                action: "publish",
                userId,
                payload: {
                    draftId: draft.id,
                    expectedRevision: Dto.conversationDraft.parse(saved.json())
                        .revision,
                },
            });
            expect(published.json()).toMatchObject({ success: true });
            const items = await db
                .select({ content: schema.rankingItemContentTable.content })
                .from(schema.rankingItemTable)
                .innerJoin(
                    schema.rankingItemContentTable,
                    eq(
                        schema.rankingItemContentTable.id,
                        schema.rankingItemTable.currentContentId,
                    ),
                )
                .innerJoin(
                    schema.conversationTable,
                    eq(
                        schema.conversationTable.id,
                        schema.rankingItemTable.conversationId,
                    ),
                )
                .where(eq(schema.conversationTable.projectId, projectId))
                .orderBy(
                    schema.rankingItemTable.position,
                    schema.rankingItemTable.id,
                );
            expect(items.map((item) => item.content)).toEqual(documents);
        },
    );

    it("reports the invalid QV item before resolving the publication target", async () => {
        const result = await conversationWrite.create({
            userId: randomUUID(),
            displayLanguage: "en",
            request: Dto.createNewConversationRequest.parse({
                conversationType: "prioritizing",
                prioritizationType: "qv",
                creditPricing: "quadratic",
                conversationTitle: "Priorities",
                isIndexed: true,
                participationMode: "guest",
                projectSlug: "missing-project",
                seedStatements: [
                    { content: "Valid proposal" },
                    { content: "<p><br></p>" },
                ],
            }),
        });
        expect(result).toMatchObject({
            success: false,
            failure: {
                target: "seed_opinion",
                index: 1,
                reason: "plain_text_empty",
            },
        });
    });

    it("still publishes a full legacy create request without creating a draft", async () => {
        const { userId, projectSlug } = await project();
        const result = await conversationWrite.create({
            userId,
            displayLanguage: "en",
            request: Dto.createNewConversationRequest.parse({
                conversationType: "polis",
                conversationTitle: "Legacy direct publish",
                isIndexed: true,
                participationMode: "guest",
                seedOpinionList: [],
            }),
        });
        if (!result.success) throw new Error(result.failure.reason);
        expect(result.conversationSlugId).toBeTypeOf("string");
        expect(
            (
                await post({ action: "list", userId, payload: { projectSlug } })
            ).json(),
        ).toEqual({ drafts: [] });
    });

    it("resumes a Gathering draft after a project rename and publishes its configured format", async () => {
        const { userId, projectId, projectSlug, createDraft } = await project();
        const draft = await createDraft("gathering");
        const newSlug = `${projectSlug}-renamed`;
        await db
            .update(schema.projectTable)
            .set({ slug: newSlug })
            .where(eq(schema.projectTable.id, projectId));
        const fieldId = randomUUID();
        const saved = await post({
            action: "save",
            userId,
            payload: {
                draftId: draft.id,
                expectedRevision: draft.revision,
                content: {
                    conversationType: "gathering",
                    conversationTitle: "Gather ideas",
                    gathering: {
                        gatheringMode: "new",
                        responseVisibility: "facilitators",
                        responseFormat: [
                            {
                                fieldId,
                                label: "Idea",
                                required: true,
                                characterLimit: 100,
                            },
                        ],
                    },
                },
            },
        });
        const updated = Dto.conversationDraft.parse(saved.json());
        expect(updated.projectSlug).toBe(newSlug);
        const published = await post({
            action: "publish",
            userId,
            payload: { draftId: draft.id, expectedRevision: updated.revision },
        });
        expect(published.json()).toMatchObject({ success: true });
        expect(
            await db
                .select({
                    visibility: schema.gatheringConfigTable.responseVisibility,
                })
                .from(schema.conversationTable)
                .innerJoin(
                    schema.gatheringConfigTable,
                    eq(
                        schema.conversationTable.gatheringConfigId,
                        schema.gatheringConfigTable.id,
                    ),
                )
                .where(eq(schema.conversationTable.projectId, projectId)),
        ).toEqual([{ visibility: "facilitators" }]);
    });

    it("paginates stable draft summaries and omits discarded drafts", async () => {
        const { userId, projectSlug, createDraft } = await project();
        const drafts = [];
        for (let index = 0; index < 3; index += 1) {
            const draft = await createDraft("gathering");
            // Tie all timestamps so the cursor must also order by draft ID.
            await db
                .update(schema.conversationDraftTable)
                .set({ createdAt: new Date("2026-01-01T00:00:00.000Z") })
                .where(eq(schema.conversationDraftTable.id, draft.id));
            drafts.push(draft);
        }
        const [discarded, ...remaining] = drafts;
        expect(
            (
                await post({
                    action: "discard",
                    userId,
                    payload: {
                        draftId: discarded.id,
                        expectedRevision: discarded.revision,
                    },
                })
            ).statusCode,
        ).toBe(200);
        const first = Dto.listConversationDraftsResponse.parse(
            (
                await post({
                    action: "list",
                    userId,
                    payload: { projectSlug, limit: 1 },
                })
            ).json(),
        );
        expect(first.drafts).toHaveLength(1);
        expect(first.nextCursor).toBeDefined();
        const second = Dto.listConversationDraftsResponse.parse(
            (
                await post({
                    action: "list",
                    userId,
                    payload: {
                        projectSlug,
                        limit: 1,
                        before: first.nextCursor,
                    },
                })
            ).json(),
        );
        expect(second.drafts).toHaveLength(1);
        expect(second.nextCursor).toBeUndefined();
        expect(
            [...first.drafts, ...second.drafts].map(({ id }) => id).sort(),
        ).toEqual(remaining.map(({ id }) => id).sort());
    });
});
