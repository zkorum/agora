import { createHash } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import { type Script, TimeUnit } from "@valkey/valkey-glide";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { BaseLogger } from "pino";
import type { z } from "zod";
import {
    CONTENT_TRANSLATION_QUEUE_PRIORITIES,
    consumeContentTranslationUserRateLimit,
    enqueueContentTranslationWork,
} from "@/shared-backend/contentTranslationQueue.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { VALKEY_QUEUE_KEYS } from "@/shared-backend/valkeyQueues.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type { Dto } from "@/shared/types/dto.js";
import { TURNSTILE_CHALLENGE_REQUIRED } from "@/shared/types/turnstile.js";
import { nowZeroMs } from "@/shared/util.js";
import {
    type DeviceLoginStatusInternal,
    getPersonalizationUserId,
    isActiveRegisteredDeviceStatus,
    isSiteModeratorAccount,
} from "./authUtil.js";
import { isPersonalNonSeedOpinionAuthoredByUser } from "./comment.js";
import {
    requestContentTranslation,
    requestConversationContentTranslation,
    requestProjectContentTranslation,
    withReaderAdmission,
} from "./contentTranslation.js";
import type { createContentTranslationAvailabilityService } from "./contentTranslationAvailability.js";
import { toConversationContentFetchResponse } from "./conversationContent.js";
import { requestGatheringContentTranslation } from "./gatheringTranslation.js";
import { parseMappingDescriptionCursor } from "./mappingDescriptionCursor.js";
import { requestMappingGroupDescriptions } from "./mappingReport.js";
import { requestParticipantTranslation } from "./participantTranslation.js";
import { toProjectDisplayContent } from "./projectPage.js";
import type { ValkeyRef } from "./valkeyRef.js";

interface Reader {
    didWrite: string;
    deviceStatus: DeviceLoginStatusInternal;
    displayLanguage: SupportedDisplayLanguageCodes;
    token: string | undefined;
    onRateLimited: (retryAfterMs: number) => void;
}

function liveMappingVerificationKey({
    reader,
    request,
    userId,
}: {
    reader: Reader;
    request: z.infer<typeof Dto.mappingDescriptionsRequest>;
    userId: string | undefined;
}) {
    const scope = [
        reader.didWrite,
        userId,
        request.audience,
        request.conversationSlugId,
        request.analysisView ?? "facilitator_preference",
        reader.displayLanguage,
    ];
    const digest = createHash("sha256")
        .update(JSON.stringify(scope))
        .digest("hex");
    return `mapping:verified:${digest}`;
}

interface Dependencies {
    requireMappingVerification: boolean;
    db: PostgresJsDatabase;
    availability: ReturnType<
        typeof createContentTranslationAvailabilityService
    >;
    valkeyRef: ValkeyRef;
    queueScript: Script;
    rateLimitScript: Script;
    verifyChallenge: ((token: string) => Promise<boolean>) | undefined;
    log: Pick<BaseLogger, "info" | "error">;
    logProviderError: (error: unknown) => void;
}

export function createReaderTranslationService({
    requireMappingVerification,
    db,
    availability,
    valkeyRef,
    queueScript,
    rateLimitScript,
    verifyChallenge,
    log,
    logProviderError,
}: Dependencies) {
    function admission({
        reader: { token, onRateLimited },
        requesterId,
        valkey,
        verifiedMapping,
    }: {
        reader: Reader;
        requesterId: string;
        valkey: ValkeyRef["current"];
        verifiedMapping?: string;
    }) {
        return async () => {
            if (verifyChallenge && !token) {
                let verified = false;
                if (verifiedMapping && valkey) {
                    try {
                        verified =
                            (await valkey.exists([verifiedMapping])) === 1;
                    } catch (error) {
                        logProviderError(error);
                    }
                }
                if (!verified)
                    throw httpErrors.createError(
                        TURNSTILE_CHALLENGE_REQUIRED,
                        "Translation verification required",
                    );
            }
            if (!valkey)
                throw httpErrors.serviceUnavailable(
                    "Translation queue unavailable",
                );
            let limit;
            try {
                limit = await consumeContentTranslationUserRateLimit({
                    valkey,
                    script: rateLimitScript,
                    userId: requesterId,
                    maxRequests: 20,
                    windowMs: 60_000,
                });
            } catch (error) {
                logProviderError(error);
                throw httpErrors.serviceUnavailable(
                    "Translation rate limiter unavailable",
                );
            }
            if (!limit.isAllowed) {
                onRateLimited(limit.retryAfterMs);
                throw httpErrors.tooManyRequests(
                    "Translation request limit reached",
                );
            }
            if (verifyChallenge && token && !(await verifyChallenge(token)))
                throw httpErrors.forbidden();
        };
    }

    async function requestParticipant({
        reader,
        request,
    }: {
        reader: Reader;
        request: z.infer<typeof Dto.participantTranslationRequest>;
    }) {
        const { deviceStatus, didWrite } = reader;
        const valkey = valkeyRef.current;
        return await requestParticipantTranslation({
            db,
            log,
            request,
            userId: deviceStatus.isLoggedIn ? deviceStatus.userId : undefined,
            targetLanguageCode: reader.displayLanguage,
            beforeQueue: admission({
                reader,
                valkey,
                requesterId: deviceStatus.isKnown
                    ? deviceStatus.userId
                    : didWrite,
            }),
            enqueue: async (workId) => {
                await enqueueContentTranslationWork({
                    valkey,
                    script: queueScript,
                    workId,
                    priority:
                        CONTENT_TRANSLATION_QUEUE_PRIORITIES.userInteractive,
                    log,
                });
            },
        });
    }

    function readingContext(reader: Reader) {
        const userId = getPersonalizationUserId(reader.deviceStatus);
        const valkey = valkeyRef.current;
        return {
            userId,
            admit: admission({
                reader,
                valkey,
                requesterId: userId ?? reader.didWrite,
            }),
            work: { db, valkey, queueScript, log, now: nowZeroMs() },
        };
    }

    async function requestMappingDescriptions({
        reader,
        request,
    }: {
        reader: Reader;
        request: z.infer<typeof Dto.mappingDescriptionsRequest>;
    }) {
        if (requireMappingVerification && !verifyChallenge)
            throw httpErrors.serviceUnavailable("Verification unavailable");
        const userId = getPersonalizationUserId(reader.deviceStatus);
        if (
            request.audience === "management" &&
            !reader.deviceStatus.isLoggedIn
        )
            throw httpErrors.unauthorized();
        const valkey = valkeyRef.current;
        const verifiedMapping =
            verifyChallenge &&
            request.checkpointSlugId === undefined &&
            parseMappingDescriptionCursor(request.descriptionCursor).mode ===
                "live"
                ? liveMappingVerificationKey({ reader, request, userId })
                : undefined;
        const admit = admission({
            reader,
            valkey,
            requesterId: userId ?? reader.didWrite,
            verifiedMapping,
        });
        await admit();
        const result = await requestMappingGroupDescriptions({
            db,
            request,
            async wake({ conversationId, translate }) {
                const key = translate
                    ? VALKEY_QUEUE_KEYS.MAPPING_TRANSLATION_DIRTY
                    : VALKEY_QUEUE_KEYS.MAPPING_DESCRIPTION_DIRTY;
                try {
                    await valkey?.zadd(key, [
                        { element: String(conversationId), score: Date.now() },
                    ]);
                } catch (error) {
                    logProviderError(error);
                }
            },
            displayLanguage: reader.displayLanguage,
            audience:
                request.audience === "management" &&
                reader.deviceStatus.isLoggedIn
                    ? { kind: "management", userId: reader.deviceStatus.userId }
                    : { kind: "participant", userId },
        });
        if (verifiedMapping && reader.token && valkey) {
            try {
                await valkey.set(verifiedMapping, "1", {
                    expiry: { type: TimeUnit.Seconds, count: 60 },
                });
            } catch (error) {
                logProviderError(error);
            }
        }
        return result;
    }

    async function readProject({
        reader,
        request,
    }: {
        reader: Reader;
        request: z.infer<typeof Dto.projectContentFetchRequest>;
    }) {
        const { userId, admit, work } = readingContext(reader);
        const { projectSlug, conversationSlugId, sourceVersion, mode } =
            request;
        const database =
            conversationSlugId === undefined ? db : getPrimaryDatabase(db);
        return await withReaderAdmission({
            admit,
            read: async (checks) => {
                const { displayLanguage, spokenLanguages } =
                    await availability.getContentDisplayLanguagePreferences({
                        database,
                        personalizationUserId: userId,
                        headerDisplayLanguage: reader.displayLanguage,
                    });
                const { isAllowed } =
                    await availability.getContentTranslationAvailabilityForProject(
                        {
                            database,
                            projectSlug,
                            targetLanguageCode: displayLanguage,
                        },
                    );
                const result = await requestProjectContentTranslation({
                    ...work,
                    db: database,
                    projectSlug,
                    sourceVersion,
                    targetLanguageCode: displayLanguage,
                    requestMode:
                        mode === "translated" && isAllowed
                            ? request.requestMode
                            : "read_existing",
                    ...checks,
                });
                if (!result)
                    throw httpErrors.notFound("Project content not found");
                return toProjectDisplayContent({
                    content: result.content,
                    mode,
                    translationAllowed: isAllowed,
                    displayLanguage,
                    spokenLanguages,
                });
            },
        });
    }

    async function readConversation({
        reader,
        request,
    }: {
        reader: Reader;
        request: z.infer<typeof Dto.conversationContentFetchRequest>;
    }) {
        const { userId, admit, work } = readingContext(reader);
        const { conversationSlugId, sourceVersion, mode } = request;
        return await withReaderAdmission({
            admit,
            read: async (checks) => {
                const { displayLanguage, spokenLanguages } =
                    await availability.getContentDisplayLanguagePreferences({
                        personalizationUserId: userId,
                        headerDisplayLanguage: reader.displayLanguage,
                    });
                const { isAllowed, targetLanguageCode } =
                    await availability.getPreferredContentTranslationAvailabilityForConversation(
                        {
                            conversationSlugId,
                            displayLanguage,
                        },
                    );
                const result = await requestConversationContentTranslation({
                    ...work,
                    conversationSlugId,
                    sourceVersion,
                    targetLanguageCode,
                    requestMode:
                        mode === "translated" && isAllowed
                            ? request.requestMode
                            : "read_existing",
                    ...checks,
                });
                if (!result)
                    throw httpErrors.notFound("Conversation content not found");
                return toConversationContentFetchResponse({
                    content: result.content,
                    mode,
                    translationAllowed: isAllowed,
                    displayLanguage,
                    spokenLanguages,
                });
            },
        });
    }

    async function requestContent({
        reader,
        request,
    }: {
        reader: Reader;
        request: z.infer<typeof Dto.contentTranslationRequest>;
    }): Promise<z.infer<typeof Dto.contentTranslationResponse>> {
        const { userId, admit, work } = readingContext(reader);
        const { subject, targetLanguageCode, requestMode } = request;
        return await withReaderAdmission({
            admit,
            read: async (checks) => {
                const { isAllowed, multilingualSetting } =
                    subject.kind === "project"
                        ? await availability.getContentTranslationAvailabilityForProject(
                              {
                                  projectSlug: subject.projectSlug,
                                  targetLanguageCode,
                              },
                          )
                        : await availability.getContentTranslationAvailabilityForConversation(
                              {
                                  conversationSlugId:
                                      subject.conversationSlugId,
                                  targetLanguageCode,
                              },
                          );
                if (
                    !isAllowed ||
                    (subject.kind === "opinion" &&
                        userId !== undefined &&
                        (await isPersonalNonSeedOpinionAuthoredByUser({
                            db,
                            conversationSlugId: subject.conversationSlugId,
                            opinionSlugId: subject.opinionSlugId,
                            userId,
                        })))
                ) {
                    return {
                        success: false,
                        reason: "content_translation_not_enabled",
                        multilingualSetting,
                    };
                }
                const options = { ...work, targetLanguageCode, requestMode };
                const response =
                    subject.kind === "gathering_field" ||
                    subject.kind === "gathering_response"
                        ? await requestGatheringContentTranslation({
                              ...options,
                              subject,
                              didWrite: reader.didWrite,
                              // Gathering rechecks access inside its own transaction.
                              beforeQueueTranslationWork: admit,
                          })
                        : await requestContentTranslation({
                              ...options,
                              subject,
                              ...checks,
                              requesterIsSiteModerator:
                                  subject.kind === "opinion" &&
                                  userId !== undefined &&
                                  isActiveRegisteredDeviceStatus(
                                      reader.deviceStatus,
                                  ) &&
                                  (await isSiteModeratorAccount({
                                      db,
                                      userId,
                                  })),
                          });
                if (!response)
                    throw httpErrors.notFound(
                        "Content translation subject not found",
                    );
                return { ...response, success: true };
            },
        });
    }

    return {
        requestMappingDescriptions,
        requestParticipant,
        readProject,
        readConversation,
        requestContent,
    };
}
