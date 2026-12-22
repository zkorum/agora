import { httpErrors } from "@fastify/sensible";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Dto } from "@/shared/types/dto.js";
import {
    geographyRequest,
    geographyResponse,
} from "@/shared/surveyGeography.js";
import { readGeography } from "@/service/survey/geography.js";
import { getReplicaDatabase } from "@/shared-backend/db.js";
import { nowZeroMs } from "@/shared/util.js";
import type { ValkeyRef } from "@/service/valkeyRef.js";
import { requireConversationCapabilityBySlug } from "@/service/organizationAuthorization.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";
import { z } from "zod";
import type { GoogleCloudCredentials } from "@/shared-backend/googleCloudAuth.js";
import { getPersonalizationUserId } from "@/service/authUtil.js";
import { requirePublicCommunityResults } from "@/service/communityResultsVisibility.js";
import type { ConversationEmailUpdateService } from "@/service/conversationEmailUpdate.js";
import type { createSurveyPresentationService } from "@/service/surveyPresentation.js";
import { readActivitySurveyReport } from "@/service/activitySurveyReport.js";
import {
    fetchProjectSurvey,
    saveProjectSurvey,
} from "@/service/projectSurvey.js";
import { getConversationParticipationStatus } from "@/service/participationGate.js";
import {
    getParticipantOnboardingStatus,
    readParticipantOnboardingConsent,
    requireOnboardingConversation,
    saveParticipantOnboardingConsent,
    toParticipantStatus,
} from "@/service/conversationOnboarding.js";
import {
    readPublishedActivitySurvey,
    savePublishedActivitySurvey,
} from "@/service/publishedActivitySurvey.js";
import * as surveyService from "@/service/survey.js";
import { getSurveyParticipationStatus } from "@/service/surveyParticipation.js";
import {
    acceptsSurveyWriteIns,
    legacySurveyQuestion,
    legacySurveySave,
    legacySurveyWithdrawal,
} from "./legacySurvey.js";

const surveyResultsRateLimitConfig = {
    max: 60,
    timeWindow: 60 * 1000,
    groupId: "survey-results",
};

interface SurveyOptions {
    db: PostgresJsDatabase;
    enqueueTranslationWork: (workIds: number[]) => Promise<void>;
    googleCloudCredentials: GoogleCloudCredentials | undefined;
    queueValkeyRef: ValkeyRef;
    auth: RequestAuthentication;
    conversationEmailUpdateService: ConversationEmailUpdateService;
    conversationEmailUpdateOptions: Parameters<
        typeof saveParticipantOnboardingConsent
    >[0]["emailUpdateOptions"];
    surveyPresentation: ReturnType<typeof createSurveyPresentationService>;
}

export const surveyRoutes: FastifyPluginCallbackZod<SurveyOptions> = (
    api,
    {
        db,
        auth,
        googleCloudCredentials,
        enqueueTranslationWork,
        queueValkeyRef,
        conversationEmailUpdateService,
        conversationEmailUpdateOptions,
        surveyPresentation,
    },
    done,
) => {
    async function requireSurveyEditor({
        request,
        conversationSlugId,
    }: {
        request: FastifyRequest;
        conversationSlugId: string;
    }) {
        const userId = await auth.requireAuthenticatedUserId(request);
        await requireConversationCapabilityBySlug({
            db,
            userId,
            conversationSlugId,
            capability: "conversation_edit",
        });
        return userId;
    }

    const getEmailUpdateOnboardingAction: Parameters<
        typeof getConversationParticipationStatus
    >[0]["getEmailUpdateOnboardingAction"] = (params) =>
        conversationEmailUpdateService.getParticipationOnboardingAction({
            database: db,
            ...params,
        });

    api.route({
        method: "POST",
        url: "/survey/geography/search",
        config: { rateLimit: { max: 120, timeWindow: 60000 } },
        schema: {
            body: geographyRequest,
            response: { 200: geographyResponse },
        },
        handler: async (request) =>
            readGeography({
                db: getReplicaDatabase(db),
                displayLanguage: getRequestDisplayLanguage(request),
                input: request.body,
            }),
    });

    api.route({
        method: "POST",
        url: "/survey/form/fetch",
        schema: {
            body: Dto.surveyFormFetchRequest,
            response: { 200: Dto.surveyFormFetchResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const form = await surveyPresentation.readForm({
                conversationSlugId: request.body.conversationSlugId,
                scopedRevision: request.body.scopedRevision ?? false,
                personalizationUserId: await auth.getOptionalReaderId(request),
                headerDisplayLanguage: getRequestDisplayLanguage(request),
            });
            if (!form.success || acceptsSurveyWriteIns(request)) return form;
            return {
                ...form,
                questions: form.questions.map(legacySurveyQuestion),
            };
        },
    });
    api.route({
        method: "POST",
        url: "/conversation/participant/onboarding/survey/read",
        schema: {
            summary: "Read the current participant survey",
            security: [{ BearerAuth: [] }, {}],
            body: Dto.surveyFormFetchRequest,
            response: { 200: Dto.participantOnboardingSurveyReadResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            await requireOnboardingConversation({
                db,
                conversationSlugId: request.body.conversationSlugId,
            });
            const deviceStatus = await auth.getOptionalDeviceStatus(request);
            return await surveyPresentation.readOnboardingSurvey({
                deviceStatus,
                scopedRevision: request.body.scopedRevision ?? false,
                conversationSlugId: request.body.conversationSlugId,
                personalizationUserId: getPersonalizationUserId(deviceStatus),
                headerDisplayLanguage: getRequestDisplayLanguage(request),
                displayLanguageSource: "request",
            });
        },
    });
    api.post(
        "/conversation/participant/survey/withdraw",
        {
            schema: {
                body: Dto.participantSurveyWithdrawal,
                response: { 200: Dto.participantSurveyWithdrawalResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { didWrite } = await auth.verifyUcan(request);
            const { conversationSlugId } = request.body;
            await requireOnboardingConversation({ db, conversationSlugId });
            const result = await surveyService.withdrawSurveyResponse({
                db,
                conversationSlugId,
                review: request.body,
                didWrite,
                now: nowZeroMs(),
                valkey: queueValkeyRef.current,
                skipEmailUpdateConsent: true,
                getEmailUpdateOnboardingAction:
                    conversationEmailUpdateService.getParticipationOnboardingAction,
            });
            return { withdrawn: result.success };
        },
    );
    api.post(
        "/conversation/participant/survey/withdraw/status",
        {
            schema: {
                body: Dto.participantSurveyWithdrawalOutcome,
                response: { 200: Dto.participantSurveyWithdrawalResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            await requireOnboardingConversation({
                db,
                conversationSlugId: request.body.conversationSlugId,
            });
            return await surveyService.readSurveyWithdrawalOutcome({
                db,
                userId: deviceStatus.userId,
                request: request.body,
            });
        },
    );
    api.route({
        method: "POST",
        url: "/conversation/participation/status",
        schema: {
            body: Dto.conversationParticipationStatusRequest,
            response: { 200: Dto.conversationParticipationStatusResponse },
        },
        handler: async (request) => {
            const deviceStatus = await auth.getOptionalDeviceStatus(request);
            return await getConversationParticipationStatus({
                db,
                conversationSlugId: request.body.conversationSlugId,
                deviceStatus,
                getEmailUpdateOnboardingAction,
                skipEmailUpdateConsent: request.body.skipEmailUpdateConsent,
            });
        },
    });
    api.route({
        method: "POST",
        url: "/conversation/participant/onboarding/status",
        schema: {
            summary:
                "Check participation eligibility and the next onboarding step",
            security: [{ BearerAuth: [] }, {}],
            body: Dto.participantOnboardingStatusRequest,
            response: { 200: Dto.participantOnboardingStatusResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const deviceStatus = await auth.getOptionalDeviceStatus(request);
            return await getParticipantOnboardingStatus({
                db,
                conversationSlugId: request.body.conversationSlugId,
                deviceStatus,
                getEmailUpdateOnboardingAction,
            });
        },
    });
    api.route({
        method: "POST",
        url: "/conversation/participant/onboarding/consent/read",
        schema: {
            summary: "Read the participant's email consent for this activity",
            security: [{ BearerAuth: [] }],
            body: Dto.participantOnboardingStatusRequest,
            response: { 200: Dto.participantOnboardingConsentReadResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const userId = await auth.requireAuthenticatedUserId(request);
            return await readParticipantOnboardingConsent({
                database: db,
                userId,
                conversationSlugId: request.body.conversationSlugId,
                emailUpdates: conversationEmailUpdateService,
            });
        },
    });
    api.route({
        method: "POST",
        url: "/conversation/participant/onboarding/consent/save",
        schema: {
            summary:
                "Save the current email consent choice and check participation",
            security: [{ BearerAuth: [] }],
            body: Dto.participantOnboardingConsentSaveRequest,
            response: { 200: Dto.participantOnboardingConsentSaveResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { deviceStatus } =
                await auth.requireRegisteredDevice(request);
            return await saveParticipantOnboardingConsent({
                db,
                deviceStatus,
                request: request.body,
                emailUpdateOptions: conversationEmailUpdateOptions,
            });
        },
    });
    api.route({
        method: "POST",
        url: "/survey/status/check",
        schema: {
            body: Dto.surveyStatusCheckRequest,
            response: { 200: Dto.surveyStatusCheckResponse },
        },
        handler: async (request) => {
            const deviceStatus = await auth.getOptionalDeviceStatus(request);
            return await getSurveyParticipationStatus({
                db,
                conversationSlugId: request.body.conversationSlugId,
                participantId: getPersonalizationUserId(deviceStatus),
            });
        },
    });
    api.route({
        method: "POST",
        url: "/survey/answer/save",
        schema: {
            body: Dto.surveyAnswerSaveRequest,
            response: { 200: Dto.surveyAnswerSaveResponse },
        },
        handler: async (request) => {
            const { didWrite } = await auth.verifyUcan(request);
            const result = await surveyService.saveSurveyAnswer({
                db,
                conversationSlugId: request.body.conversationSlugId,
                questionSlugId: request.body.questionSlugId,
                expectedQuestionSemanticVersion:
                    request.body.expectedQuestionSemanticVersion,
                knownSurveyRevision: request.body.knownSurveyRevision,
                reviewToken: request.body.reviewToken,
                answer: request.body.answer,
                didWrite,
                userAgent: request.headers["user-agent"] ?? "Unknown device",
                now: nowZeroMs(),
                currentDisplayLanguage: getRequestDisplayLanguage(request),
                valkey: queueValkeyRef.current,
                skipEmailUpdateConsent: request.body.skipEmailUpdateConsent,
                getEmailUpdateOnboardingAction:
                    conversationEmailUpdateService.getParticipationOnboardingAction,
            });
            return acceptsSurveyWriteIns(request)
                ? result
                : legacySurveySave(result);
        },
    });
    api.route({
        method: "POST",
        url: "/conversation/participant/onboarding/survey/save",
        schema: {
            summary: "Save a survey answer and check participation",
            security: [{ BearerAuth: [] }],
            body: Dto.participantOnboardingSurveySaveRequest,
            response: { 200: Dto.participantOnboardingSurveySaveResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { didWrite } = await auth.verifyUcan(request);
            await requireOnboardingConversation({
                db,
                conversationSlugId: request.body.conversationSlugId,
            });
            const result = await surveyService.saveSurveyAnswer({
                db,
                ...request.body,
                projectQuestionIdFormat: "uuid",
                didWrite,
                userAgent: request.headers["user-agent"] ?? "Unknown device",
                now: nowZeroMs(),
                currentDisplayLanguage: getRequestDisplayLanguage(request),
                valkey: queueValkeyRef.current,
                skipEmailUpdateConsent: false,
                getEmailUpdateOnboardingAction:
                    conversationEmailUpdateService.getParticipationOnboardingAction,
            });
            return {
                saved: result.success,
                reviewToken: result.success ? result.reviewToken : undefined,
                participationStatus: toParticipantStatus(
                    result.participationStatus,
                ),
            };
        },
    });
    api.route({
        method: "POST",
        url: "/project/survey/response/withdraw",
        schema: {
            body: Dto.projectSurveyResponseWithdrawRequest,
            response: { 200: Dto.projectSurveyResponseWithdrawResponse },
        },
        handler: async (request) => {
            const { didWrite } = await auth.requireGuestOrLoggedIn(request);
            if (!request.body.activity?.expectedForm?.reviewToken)
                throw httpErrors.conflict(
                    "Review survey answers before withdrawal",
                );
            const result = await surveyService.withdrawSurveyResponse({
                db,
                ...request.body.activity,
                projectId: request.body.projectId,
                didWrite,
                now: nowZeroMs(),
                userAgent: request.headers["user-agent"] ?? "Unknown device",
                currentDisplayLanguage: getRequestDisplayLanguage(request),
                valkey: queueValkeyRef.current,
                getEmailUpdateOnboardingAction:
                    conversationEmailUpdateService.getParticipationOnboardingAction,
            });
            return acceptsSurveyWriteIns(request)
                ? result
                : legacySurveyWithdrawal(result);
        },
    });
    api.route({
        method: "POST",
        url: "/survey/response/withdraw",
        schema: {
            body: Dto.surveyResponseWithdrawRequest,
            response: { 200: Dto.surveyResponseWithdrawResponse },
        },
        handler: async (request) => {
            const { didWrite } = await auth.verifyUcan(request);
            if (!request.body.expectedForm?.reviewToken)
                throw httpErrors.conflict(
                    "Review survey answers before withdrawal",
                );
            const result = await surveyService.withdrawSurveyResponse({
                db,
                conversationSlugId: request.body.conversationSlugId,
                expectedForm: request.body.expectedForm,
                didWrite,
                userAgent: request.headers["user-agent"] ?? "Unknown device",
                now: nowZeroMs(),
                currentDisplayLanguage: getRequestDisplayLanguage(request),
                skipEmailUpdateConsent: request.body.skipEmailUpdateConsent,
                getEmailUpdateOnboardingAction:
                    conversationEmailUpdateService.getParticipationOnboardingAction,
                valkey: queueValkeyRef.current,
            });
            return acceptsSurveyWriteIns(request)
                ? result
                : legacySurveyWithdrawal(result);
        },
    });
    api.route({
        method: "POST",
        url: "/survey/config/update",
        schema: {
            body: Dto.surveyConfigUpdateRequest,
            response: { 200: Dto.surveyConfigUpdateResponse },
        },
        handler: async (request) => {
            const userId = await requireSurveyEditor({
                request,
                conversationSlugId: request.body.conversationSlugId,
            });
            return await surveyService.saveSurveyConfigByAuthor({
                db,
                expectedVersion: request.body.expectedVersion,
                conversationSlugId: request.body.conversationSlugId,
                userId,
                surveyConfig: request.body.surveyConfig,
                now: nowZeroMs(),
                googleCloudCredentials,
                enqueueTranslationWork,
                valkey: queueValkeyRef.current,
            });
        },
    });
    api.route({
        method: "POST",
        url: "/survey/config/delete",
        schema: {
            body: Dto.surveyConfigDeleteRequest,
            response: { 200: Dto.surveyConfigDeleteResponse },
        },
        handler: async (request) => {
            const userId = await requireSurveyEditor({
                request,
                conversationSlugId: request.body.conversationSlugId,
            });
            const { surveyGate } = await surveyService.saveSurveyConfigByAuthor(
                {
                    db,
                    expectedVersion: request.body.expectedVersion,
                    conversationSlugId: request.body.conversationSlugId,
                    userId,
                    surveyConfig: null,
                    enqueueTranslationWork,
                    now: nowZeroMs(),
                    valkey: queueValkeyRef.current,
                },
            );
            return {
                success: true as const,
                surveyGate,
            };
        },
    });
    for (const kind of ["participant", "management"] as const) {
        api.post(
            `/conversation/${kind}/survey/report`,
            {
                config: { rateLimit: surveyResultsRateLimitConfig },
                schema: {
                    body: Dto.activitySurveyReportRequest,
                    response: { 200: Dto.activitySurveyReportResponse },
                },
            },
            async (request, reply) => {
                reply.header("Cache-Control", "private, no-store");
                return await readActivitySurveyReport({
                    db,
                    ...request.body,
                    displayLanguage: getRequestDisplayLanguage(request),
                    audience:
                        kind === "management"
                            ? {
                                  kind,
                                  userId: await auth.requireAuthenticatedUserId(
                                      request,
                                  ),
                              }
                            : {
                                  kind,
                                  userId: await auth.getOptionalReaderId(
                                      request,
                                  ),
                              },
                });
            },
        );
    }
    api.route({
        method: "POST",
        url: "/survey/results/aggregated",
        config: {
            rateLimit: surveyResultsRateLimitConfig,
        },
        schema: {
            body: Dto.surveyResultsAggregatedRequest,
            response: { 200: Dto.surveyResultsAggregatedResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            await requirePublicCommunityResults({
                db,
                conversationSlugId: request.body.conversationSlugId,
            });
            return await surveyPresentation.readAggregatedResults({
                ...request.body,
                personalizationUserId: await auth.getOptionalReaderId(request),
                headerDisplayLanguage: getRequestDisplayLanguage(request),
            });
        },
    });
    api.route({
        method: "POST",
        url: "/survey/completion/counts",
        schema: {
            body: Dto.surveyCompletionCountsRequest,
            response: { 200: Dto.surveyCompletionCountsResponse },
        },
        handler: async (request) => {
            const userId = await requireSurveyEditor({
                request,
                conversationSlugId: request.body.conversationSlugId,
            });
            return await surveyService.fetchSurveyCompletionCounts({
                db,
                conversationSlugId: request.body.conversationSlugId,
                userId,
            });
        },
    });

    api.post(
        "/conversation/management/survey/get",
        {
            schema: {
                body: Dto.readPublishedActivitySurvey,
                response: { 200: Dto.publishedActivitySurvey },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await readPublishedActivitySurvey({
                ...request.body,
                db,
                userId: await auth.requireAuthenticatedUserId(request),
            });
        },
    );
    api.post(
        "/conversation/management/survey/save",
        {
            schema: {
                body: Dto.savePublishedActivitySurvey,
                response: { 200: z.strictObject({ success: z.literal(true) }) },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await savePublishedActivitySurvey({
                ...request.body,
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                now: nowZeroMs(),
                googleCloudCredentials,
                enqueueTranslationWork,
                valkey: queueValkeyRef.current,
            });
        },
    );
    api.post(
        "/conversation/management/qv/survey/save",
        {
            schema: {
                body: Dto.savePublishedQvSurvey,
                response: { 200: z.strictObject({ success: z.literal(true) }) },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await surveyService.savePublishedQvSurvey({
                ...request.body,
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                now: nowZeroMs(),
                googleCloudCredentials,
                enqueueTranslationWork,
                valkey: queueValkeyRef.current,
            });
        },
    );

    api.route({
        method: "POST",
        url: "/project/survey/fetch",
        schema: {
            tags: ["project"],
            body: Dto.fetchProjectSurveyRequest,
            response: { 200: Dto.projectSurveyAuthoringResponse },
        },
        handler: async (request) =>
            fetchProjectSurvey({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                projectSlug: request.body.projectSlug,
            }),
    });

    api.route({
        method: "POST",
        url: "/project/survey/save",
        schema: {
            tags: ["project"],
            body: Dto.saveProjectSurveyRequest,
            response: { 200: Dto.projectSurveyAuthoringResponse },
        },
        handler: async (request) =>
            saveProjectSurvey({
                valkey: queueValkeyRef.current,
                db,
                enqueueTranslationWork,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            }),
    });

    done();
};
