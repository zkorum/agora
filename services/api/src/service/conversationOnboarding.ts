import { httpErrors } from "@fastify/sensible";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import {
    Dto,
    type ConversationParticipationStatus,
    type ConversationOnboardingPreferenceSaveRequest,
    type ConversationOnboardingPreferenceSaveResponse,
    type SurveyFormFetchResponse,
} from "@/shared/types/dto.js";
import type { DeviceLoginStatusExtended } from "@/shared/types/zod.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { createConversationEmailUpdateService } from "./conversationEmailUpdate.js";
import {
    getConversationParticipationStatus,
    resolveConversationParticipation,
} from "./participationGate.js";
import { surveyReviewToken } from "./survey.js";
import { fetchConversationLink } from "./projectLinks.js";
import { participationRestriction } from "./participationRestriction.js";

type StatusInput = Omit<
    Parameters<typeof getConversationParticipationStatus>[0],
    "skipEmailUpdateConsent"
>;
type ParticipantConsentRequest = z.infer<
    typeof Dto.participantOnboardingConsentSaveRequest
>;
type ParticipantStatus = z.infer<
    typeof Dto.participantOnboardingStatusResponse
>;

// Legacy eligibility alone doesn't check whether the parent project and its
// content are still available to the standalone participant page.
export async function requireOnboardingConversation({
    db,
    conversationSlugId,
}: Pick<StatusInput, "db" | "conversationSlugId">) {
    const link = await fetchConversationLink({ db, conversationSlugId });
    if (!link) throw httpErrors.notFound("Conversation not found");
}

function participantQuestionId(id: string): string {
    // The legacy project reference is <database id>:<stable question UUID>.
    return id.slice(id.indexOf(":") + 1);
}

export async function toParticipantOnboardingSurvey({
    form,
    db,
    conversationSlugId,
    deviceStatus,
    userId,
}: {
    form: SurveyFormFetchResponse;
    db: PostgresJsDatabase;
    conversationSlugId: string;
    deviceStatus: DeviceLoginStatusExtended;
    userId: string | undefined;
}): Promise<z.infer<typeof Dto.participantOnboardingSurveyReadResponse>> {
    if (!form.success) return form;
    const eligibility = await resolveConversationParticipation({
        db: getPrimaryDatabase(db),
        conversationSlugId,
        deviceStatus,
        requireCompletedSurvey: false,
    });
    return {
        success: true,
        reviewToken: surveyReviewToken({ form, userId }),
        canEdit:
            eligibility.success &&
            (!userId ||
                !(await participationRestriction({
                    db,
                    userId,
                    conversationId: eligibility.conversationId,
                    action: "survey",
                }))),
        isClosed:
            !eligibility.success &&
            eligibility.reason === "conversation_closed",
        currentRevision: form.currentRevision,
        surveyGate: form.surveyGate,
        questions: form.questions.map((question) => ({
            ...question,
            questionSlugId: participantQuestionId(question.questionSlugId),
        })),
    };
}

export function toParticipantStatus(
    status: ConversationParticipationStatus,
): ParticipantStatus {
    if (status.status !== "onboarding_required") return status;
    if (status.nextStep.kind === "survey") {
        const { routeResolution } = status.nextStep;
        return {
            status: status.status,
            nextStep: {
                kind: "survey",
                routeResolution:
                    routeResolution.kind === "question"
                        ? {
                              kind: "question",
                              questionSlugId: participantQuestionId(
                                  routeResolution.questionSlugId,
                              ),
                          }
                        : routeResolution,
            },
        };
    }
    if (status.nextStep.kind !== "email_updates")
        return { status: status.status, nextStep: status.nextStep };
    return {
        status: "onboarding_required",
        nextStep: {
            kind: "email_updates",
            scope:
                status.nextStep.action.operation === "set_project_preference"
                    ? "project"
                    : "conversation",
        },
    };
}

export async function getParticipantOnboardingStatus(
    input: StatusInput,
): Promise<ParticipantStatus> {
    await requireOnboardingConversation(input);
    return toParticipantStatus(
        await getConversationParticipationStatus({
            ...input,
            db: getPrimaryDatabase(input.db),
            skipEmailUpdateConsent: false,
        }),
    );
}

export async function saveParticipantOnboardingConsent({
    db,
    deviceStatus,
    request,
    emailUpdateOptions,
}: {
    db: PostgresJsDatabase;
    deviceStatus: Extract<DeviceLoginStatusExtended, { isKnown: true }>;
    request: ParticipantConsentRequest;
    emailUpdateOptions: Omit<
        Parameters<typeof createConversationEmailUpdateService>[0],
        "db"
    >;
}): Promise<z.infer<typeof Dto.participantOnboardingConsentSaveResponse>> {
    return await db.transaction(async (tx) => {
        await requireOnboardingConversation({
            db: tx,
            conversationSlugId: request.conversationSlugId,
        });
        const emailUpdates = createConversationEmailUpdateService({
            ...emailUpdateOptions,
            db: tx,
        });
        const read: StatusInput = {
            db: tx,
            conversationSlugId: request.conversationSlugId,
            deviceStatus,
            getEmailUpdateOnboardingAction: (params) =>
                emailUpdates.getParticipationOnboardingAction({
                    database: tx,
                    ...params,
                }),
        };
        const status = await getConversationParticipationStatus({
            ...read,
            skipEmailUpdateConsent: false,
        });
        if (
            status.status !== "onboarding_required" ||
            status.nextStep.kind !== "email_updates"
        )
            return {
                saved: false,
                participationStatus: toParticipantStatus(status),
            };
        const projected = toParticipantStatus(status);
        const { action } = status.nextStep;
        const scope =
            action.operation === "set_project_preference"
                ? "project"
                : "conversation";
        if (scope !== request.scope)
            return { saved: false, participationStatus: projected };

        const { initialEnabled: _initialEnabled, ...target } = action;
        const result = await saveConversationOnboardingPreference({
            db: tx,
            deviceStatus,
            request: { ...target, enabled: request.enabled },
            emailUpdateOptions,
        });
        return {
            saved: result.success,
            participationStatus: result.success
                ? toParticipantStatus(result.participationStatus)
                : await getParticipantOnboardingStatus(read),
        };
    });
}

export async function readParticipantOnboardingConsent(
    input: Parameters<
        ReturnType<
            typeof createConversationEmailUpdateService
        >["getParticipationConsent"]
    >[0] & {
        emailUpdates: ReturnType<typeof createConversationEmailUpdateService>;
    },
): Promise<z.infer<typeof Dto.participantOnboardingConsentReadResponse>> {
    const { emailUpdates, ...params } = input;
    await requireOnboardingConversation({
        db: params.database,
        conversationSlugId: params.conversationSlugId,
    });
    const consent = await emailUpdates.getParticipationConsent({
        ...params,
        database: getPrimaryDatabase(params.database),
    });
    if (!consent) return { state: "unavailable" };
    return { state: consent.state, scope: consent.scope };
}

export async function saveConversationOnboardingPreference({
    db,
    deviceStatus,
    request,
    emailUpdateOptions,
}: {
    db: PostgresJsDatabase;
    deviceStatus: Extract<DeviceLoginStatusExtended, { isKnown: true }>;
    request: ConversationOnboardingPreferenceSaveRequest;
    emailUpdateOptions: Omit<
        Parameters<typeof createConversationEmailUpdateService>[0],
        "db"
    >;
}): Promise<ConversationOnboardingPreferenceSaveResponse> {
    return await db.transaction(async (tx) => {
        const emailUpdates = createConversationEmailUpdateService({
            ...emailUpdateOptions,
            db: tx,
        });
        const preferenceRequest =
            Dto.conversationEmailUpdatePreferenceUpdateRequest.parse(
                request.operation === "set_project_preference"
                    ? {
                          operation: request.operation,
                          projectSlug: request.projectSlug,
                          enabled: request.enabled,
                          source: {
                              kind: "onboarding",
                              conversationSlugId: request.conversationSlugId,
                          },
                      }
                    : {
                          operation: request.operation,
                          conversationSlugId: request.conversationSlugId,
                          enabled: request.enabled,
                          source: "onboarding",
                      },
            );
        const response = await emailUpdates.updatePreference({
            userId: deviceStatus.userId,
            request: preferenceRequest,
        });
        if (!response.success) return response;
        const participationStatus = await getConversationParticipationStatus({
            db: tx,
            deviceStatus,
            conversationSlugId: request.conversationSlugId,
            skipEmailUpdateConsent: false,
            getEmailUpdateOnboardingAction: (params) =>
                emailUpdates.getParticipationOnboardingAction({
                    database: tx,
                    ...params,
                }),
        });
        return { ...response, participationStatus };
    });
}
