import { Script } from "@valkey/valkey-glide";
import type { FastifyInstance } from "fastify";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { config, log } from "@/app.js";
import { enqueueEagerContentTranslationWork } from "@/service/contentTranslation.js";
import { createContentTranslationAvailabilityService } from "@/service/contentTranslationAvailability.js";
import { createReaderTranslationService } from "@/service/readerTranslation.js";
import { createSurveyPresentationService } from "@/service/surveyPresentation.js";
import type { ValkeyRef } from "@/service/valkeyRef.js";
import {
    CONTENT_TRANSLATION_USER_RATE_LIMIT_SCRIPT,
    ENQUEUE_CONTENT_TRANSLATION_WORK_SCRIPT,
} from "@/shared-backend/contentTranslationQueue.js";
import { TRANSLATION_TURNSTILE_ACTION } from "@/shared/types/turnstile.js";
import { nowZeroMs } from "@/shared/util.js";
import {
    configuredTurnstile,
    logTranslationRateLimitError,
} from "./providers.js";

export function configureTranslation({
    server,
    db,
    valkeyRef,
}: {
    server: FastifyInstance;
    db: PostgresJsDatabase;
    valkeyRef: ValkeyRef;
}) {
    const queueScript = new Script(ENQUEUE_CONTENT_TRANSLATION_WORK_SCRIPT);
    const rateLimitScript = new Script(
        CONTENT_TRANSLATION_USER_RATE_LIMIT_SCRIPT,
    );
    server.addHook("onClose", (_server, done) => {
        queueScript.release();
        rateLimitScript.release();
        done();
    });

    const availability = createContentTranslationAvailabilityService(db);
    const readerTranslation = createReaderTranslationService({
        requireMappingVerification:
            config.NODE_ENV === "production" || config.NODE_ENV === "staging",
        db,
        availability,
        valkeyRef,
        queueScript,
        rateLimitScript,
        log,
        logProviderError: logTranslationRateLimitError,
        verifyChallenge: configuredTurnstile(TRANSLATION_TURNSTILE_ACTION)
            ?.verify,
    });
    const surveyPresentation = createSurveyPresentationService({
        db,
        resolvePreferences:
            availability.getDisplayContentPreferencesForConversation,
    });
    async function enqueueTranslationWork(workIds: number[]) {
        await enqueueEagerContentTranslationWork({
            valkey: valkeyRef.current,
            workIds,
            now: nowZeroMs(),
        });
    }

    return {
        readerTranslation,
        surveyPresentation,
        enqueueTranslationWork,
        getDisplayContentPreferencesForConversation:
            availability.getDisplayContentPreferencesForConversation,
        getContentDisplayLanguagePreferences:
            availability.getContentDisplayLanguagePreferences,
    };
}
