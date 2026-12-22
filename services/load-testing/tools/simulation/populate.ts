import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { rsa } from "@ucans/ucans";
import {
    MAPPING_GENERATION_TURNSTILE_ACTION,
    PHONE_SMS_TURNSTILE_ACTION,
    SEED_SUGGESTIONS_TURNSTILE_ACTION,
    TURNSTILE_CHALLENGE_REQUIRED,
} from "../../../shared/src/types/turnstile.ts";
import { z } from "zod";
import * as api from "../../../app/src/lib/api/generated/zod.gen.ts";
import {
    algorithm,
    isSubmission,
    lostReply,
    participantClient,
    type Post,
    type Transport,
} from "../../src/participation/client.ts";
import { type Activity, type Project } from "../../src/participation/plan.ts";

const slug = () => randomBytes(5).toString("base64url");
export const ideas = [
    "Keep the riverside path open",
    "Protect the wetland habitat",
    "Add shade along the trail",
    "Mark safe crossings",
    "Provide a step-free route",
    "Add bike parking by the entrance",
    "Close the path to cyclists at weekends",
    "Light the trail after dark",
    "Keep the riverbank free of new buildings",
    "Replace on-street parking with wider sidewalks",
];
const titles = {
    gathering: "Where do you feel unsafe?",
    mapping: "How should the river trail change?",
    bws: "Which upgrades matter most and least?",
    pairwise: "Compare trail upgrades",
    qv: "Allocate this year's improvement budget",
};
type Challenge = "off" | "success" | "reject-then-success";
const mappingChallenge = new Error("Mapping verification required");
function transport({
    discard,
    turnstile,
}: {
    discard: boolean;
    turnstile: Challenge | "mapping";
}): Transport {
    return async ({ url, body, authorization, operation }) => {
        const token =
            turnstile === "mapping"
                ? MAPPING_GENERATION_TURNSTILE_ACTION
                : operation !== "auth/authenticate" || turnstile === "off"
                  ? undefined
                  : turnstile === "success"
                    ? PHONE_SMS_TURNSTILE_ACTION
                    : SEED_SUGGESTIONS_TURNSTILE_ACTION;
        const response = await fetch(url, {
            method: "POST",
            headers: {
                ...(authorization ? { authorization } : {}),
                "content-type": "application/json",
                ...(token && { "x-turnstile-token": token }),
            },
            body,
            redirect: "error",
            signal: AbortSignal.timeout(10000),
        });
        if (turnstile === "reject-then-success") {
            await response.body?.cancel();
            if (response.status !== 403)
                throw new Error(
                    "Expected rejection of wrong-action phone challenge",
                );
            return response.status;
        }
        if (
            operation === "conversation/draft/linked/create" &&
            response.status === TURNSTILE_CHALLENGE_REQUIRED
        ) {
            await response.body?.cancel();
            throw mappingChallenge;
        }
        if (!response.ok)
            throw new Error(`${operation}: HTTP ${String(response.status)}`);
        if (discard && isSubmission(operation)) {
            await response.body?.cancel();
            return lostReply;
        }
        const data: unknown = await response.json();
        return data;
    };
}

export async function readCode({
    inbox,
    destination,
}: {
    inbox: string;
    destination: string;
}) {
    const file = join(
        inbox,
        createHash("sha256").update(destination).digest("hex"),
    );
    const entry = z
        .object({ code: z.int().min(0).max(999999), expires: z.iso.datetime() })
        .parse(JSON.parse(await readFile(file, "utf8")));
    if (Date.parse(entry.expires) <= Date.now()) throw new Error("OTP expired");
    await unlink(file);
    return entry.code;
}

export async function device({
    port,
    inbox,
    email,
    phoneNumber,
    discard = false,
    turnstile = "off",
}: {
    port: number;
    inbox: string;
    discard?: boolean;
    turnstile?: Challenge;
} & (
    | { email?: string; phoneNumber?: never }
    | { email?: never; phoneNumber: string }
)) {
    const pair = await crypto.subtle.generateKey(
        {
            ...algorithm,
            modulusLength: 2048,
            publicExponent: new Uint8Array([1, 0, 1]),
        },
        true,
        ["sign", "verify"],
    );
    const key = {
        did: rsa.publicKeyToOldDid(await rsa.exportKey(pair.publicKey)),
        pkcs8: Buffer.from(
            await crypto.subtle.exportKey("pkcs8", pair.privateKey),
        ).toString("base64"),
    };
    const signed = await participantClient({
        key,
        port,
        transport: transport({
            discard,
            turnstile: turnstile === "off" ? "off" : "success",
        }),
    });
    const post: Post = async (operation, body, validator, access) => {
        try {
            return await signed(operation, body, validator, access);
        } catch (error) {
            if (error !== mappingChallenge) throw error;
            // Only a rolled-back linked creation gets a fresh signed request.
            const verified = await participantClient({
                key,
                port,
                transport: transport({ discard, turnstile: "mapping" }),
            });
            return await verified(operation, body, validator);
        }
    };
    const destination = phoneNumber ?? email;
    if (destination) {
        const credential = phoneNumber
            ? { method: "phone", phoneNumber, defaultCallingCode: "1" }
            : { method: "email", email };
        const phoneRequest = {
            phoneNumber,
            defaultCallingCode: "1",
            isRequestingNewCode: false,
        };
        if (phoneNumber && turnstile === "reject-then-success") {
            const challenge = await participantClient({
                key,
                port,
                transport: transport({ discard: false, turnstile }),
            });
            await challenge("auth/authenticate", phoneRequest, z.literal(403));
        }
        const request = phoneNumber
            ? await post(
                  "auth/authenticate",
                  phoneRequest,
                  api.zPostApiV1AuthAuthenticateResponse,
              )
            : await post(
                  "auth/email/authenticate",
                  { email, isRequestingNewCode: false },
                  api.zPostApiV1AuthEmailAuthenticateResponse,
              );
        if (!request.success) throw new Error(`Signup: ${request.reason}`);
        const code = await readCode({ inbox, destination });
        const outcome = await post(
            "auth/signup/verify",
            {
                ...credential,
                code,
                attemptId: randomUUID(),
            },
            api.zPostApiV1AuthSignupVerifyResponse,
        );
        if (!outcome.success) throw new Error("Signup failed");
    }
    return { post, key };
}

async function publish({
    post,
    projectSlugId,
    organizationSlugId,
    method,
    source,
}: {
    post: Post;
    projectSlugId: string;
    organizationSlugId: string;
    method: Activity["method"];
    source?: Activity;
}): Promise<Activity> {
    const draftSlugId = slug();
    const comparison = method === "pairwise" || method === "bws";
    const path = `conversation/draft/${comparison ? "comparisons" : method}`;
    const responseFormat = [
        {
            fieldId: randomUUID(),
            label: "Observation",
            required: true,
            characterLimit: 160,
        },
    ];
    const create = {
        projectSlugId,
        draftSlugId,
        conversationTitle: titles[method],
    };
    const publish = (expectedRevision: number) => ({
        draftSlugId,
        organizationSlugId,
        expectedRevision,
    });
    const items = (method === "mapping" ? ideas : ideas.slice(0, 6)).map(
        (text) => ({
            kind: "save",
            draftSeedItemSlugId: randomBytes(16).toString("base64url"),
            content: `<p>${text}</p>`,
        }),
    );
    async function saveDraft() {
        if (method === "mapping") {
            await post(
                `${path}/create`,
                create,
                api.zPostApiV1ConversationDraftMappingCreateResponse,
            );
            const saved = await post(
                `${path}/save`,
                {
                    draftSlugId,
                    saveId: randomUUID(),
                    expectedRevision: 0,
                    change: {
                        kind: "batch",
                        seeds: items.map((item) => ({
                            kind: "seedOpinion",
                            draftSeedSlugId: item.draftSeedItemSlugId,
                            content: item.content,
                        })),
                    },
                },
                api.zPostApiV1ConversationDraftMappingSaveResponse,
            );
            return await post(
                `${path}/publish`,
                publish(saved.revision),
                api.zPostApiV1ConversationDraftMappingPublishResponse,
            );
        }
        if (method === "gathering") {
            await post(
                `${path}/create`,
                { ...create, responseFormat },
                api.zPostApiV1ConversationDraftGatheringCreateResponse,
            );
            const saved = await post(
                `${path}/save`,
                {
                    draftSlugId,
                    saveId: randomUUID(),
                    expectedRevision: 0,
                    change: {
                        communityResultsVisibility: "everyone",
                        responseSetup: {
                            responseFormat,
                        },
                    },
                },
                api.zPostApiV1ConversationDraftGatheringSaveResponse,
            );
            return await post(
                `${path}/publish`,
                publish(saved.revision),
                api.zPostApiV1ConversationDraftGatheringPublishResponse,
            );
        }
        if (method === "qv") {
            if (source) {
                const sourceConversationSlugId = source.conversationSlugId;
                const data = await post(
                    "conversation/draft/linked/contributions",
                    {
                        projectSlugId,
                        sourceConversationSlugId,
                    },
                    api.zPostApiV1ConversationDraftLinkedContributionsResponse,
                );
                if (data.sourceType !== "polis")
                    throw new Error("Missing Mapping source");
                await post(
                    "conversation/draft/linked/create",
                    {
                        ...create,
                        method,
                        source: {
                            kind: "published",
                            selection: {
                                sourceConversationSlugId,
                                sourceType: data.sourceType,
                                closeSourceOnPublish: false,
                                selectedOpinions: data.opinions.map(
                                    ({ opinionSlugId, sourceVersion }) => ({
                                        opinionSlugId,
                                        sourceVersion,
                                    }),
                                ),
                            },
                        },
                    },
                    api.zPostApiV1ConversationDraftLinkedCreateResponse,
                );
                return await post(
                    `${path}/publish`,
                    publish(0),
                    api.zPostApiV1ConversationDraftQvPublishResponse,
                );
            }
            await post(
                `${path}/create`,
                create,
                api.zPostApiV1ConversationDraftQvCreateResponse,
            );
            const saved = await post(
                `${path}/save`,
                {
                    draftSlugId,
                    saveId: randomUUID(),
                    expectedRevision: 0,
                    change: { items },
                },
                api.zPostApiV1ConversationDraftQvSaveResponse,
            );
            return await post(
                `${path}/publish`,
                publish(saved.revision),
                api.zPostApiV1ConversationDraftQvPublishResponse,
            );
        }
        await post(
            `${path}/create`,
            create,
            api.zPostApiV1ConversationDraftComparisonsCreateResponse,
        );
        const saved = await post(
            `${path}/save`,
            {
                draftSlugId,
                saveId: randomUUID(),
                expectedRevision: 0,
                change: { comparisonMethod: method, items },
            },
            api.zPostApiV1ConversationDraftComparisonsSaveResponse,
        );
        return await post(
            `${path}/publish`,
            publish(saved.revision),
            api.zPostApiV1ConversationDraftComparisonsPublishResponse,
        );
    }
    const result = await saveDraft();
    if (!result.success) throw new Error(`Cannot publish ${method}`);
    return { method, conversationSlugId: result.conversationSlugId };
}

export async function populate({
    post,
    count,
    methods,
    survey,
    accounts,
    offset = 0,
    linked = false,
    translate = false,
    emailUpdates = false,
}: {
    post: Post;
    count: number;
    methods: readonly Activity["method"][];
    survey: boolean;
    accounts: boolean;
    offset?: number;
    linked?: boolean;
    translate?: boolean;
    emailUpdates?: boolean;
}) {
    const {
        organizations: [owner],
    } = await post(
        "project/management/create-options",
        {},
        api.zPostApiV1ProjectManagementCreateOptionsResponse,
    );
    const organizationSlugId = owner.organizationSlugId;
    const projects: (Project & { projectSlugId: string })[] = [];
    for (let i = offset + 1; i <= offset + count; i++) {
        const { projectSlugId } = await post(
            "project/management/create",
            {
                projectSlugId: slug(),
                ownerOrganizationSlugIds: [organizationSlugId],
                projectTitle: `Greenways · District ${String(i)}`,
                participationMode: emailUpdates
                    ? "email_verification"
                    : accounts
                      ? "account_required"
                      : "guest",
                emailUpdates: emailUpdates
                    ? { enabled: true, contactEmail: "owner@example.org" }
                    : { enabled: false },
                languageSettings: {
                    dynamicTranslationEnabled: translate,
                    targetLanguageCodes: translate ? ["fr"] : [],
                },
            },
            api.zPostApiV1ProjectManagementCreateResponse,
        );
        const projectSlug = `greenways-${String(i)}`;
        const listing = await post(
            "project/management/share/listing",
            { projectSlugId, change: { kind: "publish" } },
            api.zPostApiV1ProjectManagementShareListingResponse,
        );
        await post(
            "project/management/share/listing",
            {
                projectSlugId,
                change: {
                    kind: "rename",
                    expectedPublicSlug: listing.publicSlug,
                    publicSlug: projectSlug,
                },
            },
            api.zPostApiV1ProjectManagementShareListingResponse,
        );
        if (survey) {
            const { editToken, surveyRevision } = await post(
                "project/management/settings/get",
                { projectSlugId },
                api.zPostApiV1ProjectManagementSettingsGetResponse,
            );
            await post(
                "project/management/settings/save",
                {
                    projectSlugId,
                    editToken,
                    surveyEdit: {
                        expectedRevision: surveyRevision,
                        survey: {
                            questions: [
                                {
                                    id: randomUUID(),
                                    prompt: "How do you usually get around?",
                                    required: true,
                                    multiple: false,
                                    options: ["Walk", "Cycle", "Transit"].map(
                                        (label) => ({
                                            id: randomUUID(),
                                            label,
                                        }),
                                    ),
                                },
                            ],
                        },
                    },
                },
                api.zPostApiV1ProjectManagementSettingsSaveResponse,
            );
        }
        const activities: Activity[] = [];
        for (const method of methods) {
            const source =
                method === "qv" && linked
                    ? activities.find((a) => a.method === "mapping")
                    : undefined;
            activities.push(
                await publish({
                    post,
                    method,
                    projectSlugId,
                    organizationSlugId,
                    source,
                }),
            );
        }
        projects.push({ projectSlug, activities, projectSlugId });
    }
    return projects;
}

// Exercise the real asynchronous review flow after participants have contributed.
// The draft remains available for facilitator review in interactive runs.
export async function generateReview({
    post,
    projectSlugId,
    sourceConversationSlugId,
    signal,
}: {
    post: Post;
    projectSlugId: string;
    sourceConversationSlugId: string;
    signal: AbortSignal;
}) {
    const path = "conversation/draft/linked";
    const draftSlugId = slug();
    await post(
        `${path}/create`,
        {
            draftSlugId,
            projectSlugId,
            conversationTitle: "How can we improve safety along the trail?",
            method: "polis",
            source: {
                kind: "published",
                selection: {
                    sourceConversationSlugId,
                    sourceType: "gathering",
                    closeSourceOnPublish: false,
                },
            },
        },
        api.zPostApiV1ConversationDraftLinkedCreateResponse,
    );
    const start = Date.now();
    for (;;) {
        const { review } = await post(
            `${path}/review`,
            { draftSlugId },
            api.zPostApiV1ConversationDraftLinkedReviewResponse,
        );
        if (review.kind !== "selected" || !review.mappingGeneration)
            throw new Error("Missing Gathering → Mapping generation");
        const { status, failure } = review.mappingGeneration;
        if (status === "ready" || status === "failed")
            return {
                status,
                failure,
                suggestions: review.mappingSuggestions?.length,
                elapsedMs: Date.now() - start,
            };
        if (status === "needs_refresh" || Date.now() - start > 60000)
            throw new Error("Gathering → Mapping generation stalled");
        await wait(500, undefined, { signal });
    }
}

export async function moderate({
    participant,
    facilitator,
    conversationSlugId,
}: {
    participant: Post;
    facilitator: Post;
    conversationSlugId: string;
}) {
    const request = { conversationSlugId, newSourceVersion: randomUUID() };
    const path = "conversation/participant/mapping/opinion";
    await participant(
        `${path}/publish`,
        {
            ...request,
            opinionBody: "Replace the town hall roof",
            target: { kind: "create" },
        },
        api.zPostApiV1ConversationParticipantMappingOpinionPublishResponse,
    );
    const outcome = await participant(
        `${path}/outcome`,
        request,
        api.zPostApiV1ConversationParticipantMappingOpinionOutcomeResponse,
    );
    if (!outcome.published)
        throw new Error("Participant statement was not published");
    const target = { conversationSlugId, opinionSlugId: outcome.opinionSlugId };
    const { notificationList } = await facilitator(
        "notification/inbox",
        {},
        api.zPostApiV1NotificationInboxResponse,
    );
    if (
        !notificationList.some(
            (item) =>
                item.type === "new_opinion" &&
                item.routeTarget.conversationSlugId === conversationSlugId &&
                item.routeTarget.opinionSlugId === outcome.opinionSlugId,
        )
    )
        throw new Error(
            "Missing facilitator notification for the new statement",
        );
    const moderation = "conversation/management/mapping/moderation";
    await facilitator(
        `${moderation}/change`,
        {
            ...target,
            action: "move",
            reason: "off_topic",
            explanation: "This activity covers riverside paths.",
        },
        api.zPostApiV1ConversationManagementMappingModerationChangeResponse,
    );
    const status = await facilitator(
        `${moderation}/status`,
        target,
        api.zPostApiV1ConversationManagementMappingModerationStatusResponse,
    );
    if (status.status !== "moderated" || status.action !== "move")
        throw new Error("Unconfirmed moderation");
}
