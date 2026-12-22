import { Script } from "@valkey/valkey-glide";
import { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import { config, log, turnstileConfig } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import { identifyFailure } from "@/shared-backend/dependencyDiagnostics.js";
import { createBudgetedSeedSource } from "@/service/seedSuggestionBudget.js";
import { createSeedSuggestionService } from "@/service/seedSuggestionService.js";
import { isCurrentOrganizationMember } from "@/service/authUtil.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    createSeedSuggestionUsageTracker,
    CONSUME_ISSUED_SEED_SUGGESTION_SCRIPT,
} from "@/service/seedSuggestionUsage.js";
import {
    createInMemorySeedSuggestionRateLimiter,
    createSeedSuggestionLimitConsumer,
    SEED_SUGGESTION_RATE_LIMITS,
    SEED_SUGGESTION_RATE_LIMIT_SCRIPT,
} from "@/service/seedSuggestionRateLimit.js";
import { createTurnstileVerifier } from "@/service/turnstile.js";
import {
    SEED_SUGGESTIONS_TURNSTILE_ACTION,
    type TurnstileAction,
} from "@/shared/types/turnstile.js";
import type { ValkeyRef } from "@/service/valkeyRef.js";
import {
    initializeGoogleCloudCredentials,
    type GoogleCloudCredentials,
} from "@/shared-backend/googleCloudAuth.js";
import { localSiteverify } from "@/runtimeProviders.js";
import type { FastifyInstance } from "fastify";

export const logTranslationRateLimitError = (error: unknown): void => {
    logApiError({
        logger: log,
        level: "warn",
        event: { event: "dependency_failed", failure: "translationRateLimit" },
        error,
    });
};
export function configuredTurnstile(action: TurnstileAction) {
    if (!turnstileConfig.enabled) return undefined;
    return createTurnstileVerifier({
        fetchSiteverify: config.AGORA_SIMULATION_ID
            ? localSiteverify
            : undefined,
        secretKey: turnstileConfig.secretKey,
        allowedHostnames: turnstileConfig.allowedHostnames,
        action,
        logError: (error) => {
            logApiError({
                logger: log,
                level: "warn",
                event: { event: "dependency_failed", failure: "turnstile" },
                error,
            });
        },
    });
}
export async function loadGoogleCredentials() {
    let googleCloudCredentials: GoogleCloudCredentials | undefined = undefined;
    if (
        config.GOOGLE_CLOUD_SERVICE_ACCOUNT_AWS_SECRET_KEY !== undefined ||
        config.GOOGLE_APPLICATION_CREDENTIALS !== undefined
    ) {
        try {
            googleCloudCredentials = await initializeGoogleCloudCredentials({
                googleCloudServiceAccountAwsSecretKey:
                    config.GOOGLE_CLOUD_SERVICE_ACCOUNT_AWS_SECRET_KEY,
                awsSecretRegion: config.AWS_SECRET_REGION,
                googleApplicationCredentialsPath:
                    config.GOOGLE_APPLICATION_CREDENTIALS,
                googleCloudTranslationLocation:
                    config.GOOGLE_CLOUD_TRANSLATION_LOCATION,
                googleCloudTranslationEndpoint:
                    config.GOOGLE_CLOUD_TRANSLATION_ENDPOINT,
                log,
            });
            log.info("[API] Google Cloud Translation initialized successfully");
        } catch (error) {
            logApiError({
                logger: log,
                level: "error",
                event: {
                    event: "dependency_failed",
                    failure: "googleCredentials",
                },
                error: identifyFailure({
                    error,
                    dependency: "google-cloud",
                    operation: "LoadCredentials",
                }),
            });
            if (
                config.NODE_ENV === "production" ||
                config.NODE_ENV === "staging"
            )
                throw new Error(
                    "Cannot load configured Google Cloud credentials",
                );
        }
    } else {
        log.info(
            "[API] Google Cloud Translation not configured - translations disabled",
        );
    }

    return googleCloudCredentials;
}
export async function configureSeedSuggestions({
    server,
    db,
    queueValkeyRef,
}: {
    server: FastifyInstance;
    db: PostgresJsDatabase;
    queueValkeyRef: ValkeyRef;
}) {
    const seedSuggestionClient =
        config.AI_SUGGESTIONS_ENABLED &&
        config.AI_SUGGESTIONS_SOURCE === "bedrock"
            ? new BedrockRuntimeClient({
                  region: config.AI_SUGGESTIONS_BEDROCK_REGION,
                  maxAttempts: 1,
              })
            : undefined;
    if (seedSuggestionClient !== undefined) {
        try {
            await seedSuggestionClient.config.credentials();
        } catch (error) {
            logApiError({
                logger: log,
                level: "error",
                event: {
                    event: "dependency_failed",
                    failure: "bedrockCredentials",
                },
                error: identifyFailure({
                    error,
                    dependency: "bedrock-runtime",
                    operation: "ResolveCredentials",
                    region: config.AI_SUGGESTIONS_BEDROCK_REGION,
                }),
            });
            seedSuggestionClient.destroy();
            throw new Error(
                "Enabled AI suggestions require resolvable AWS credentials",
            );
        }
        server.addHook("onClose", () => {
            seedSuggestionClient.destroy();
            return Promise.resolve();
        });
    }
    const seedSuggestionSource = !config.AI_SUGGESTIONS_ENABLED
        ? undefined
        : createBudgetedSeedSource({
              database: db,
              client: seedSuggestionClient,
              region: config.AI_SUGGESTIONS_BEDROCK_REGION,
              systemPrompt: config.AI_SUGGESTIONS_PROMPT,
              temperature: config.AI_SUGGESTIONS_TEMPERATURE,
              timeoutMs: config.AI_SUGGESTIONS_TIMEOUT_MS,
              modelId: config.AI_SUGGESTIONS_BEDROCK_MODEL_ID,
              logError: (error) => {
                  logApiError({
                      logger: log,
                      level: "warn",
                      event: {
                          event: "application_error",
                          failure: "seedBudgetRelease",
                      },
                      error,
                  });
              },
          });
    const seedSuggestionTurnstile = configuredTurnstile(
        SEED_SUGGESTIONS_TURNSTILE_ACTION,
    );
    const seedSuggestionRateLimitScript = new Script(
        SEED_SUGGESTION_RATE_LIMIT_SCRIPT,
    );
    const seedSuggestionConsumeScript = new Script(
        CONSUME_ISSUED_SEED_SUGGESTION_SCRIPT,
    );
    const seedSuggestionUsageTracker = createSeedSuggestionUsageTracker({
        getValkey: () => queueValkeyRef.current,
        consumeScript: seedSuggestionConsumeScript,
    });
    server.addHook("onClose", () => {
        seedSuggestionRateLimitScript.release();
        seedSuggestionConsumeScript.release();
        return Promise.resolve();
    });

    const seedSuggestionService = createSeedSuggestionService({
        sourceFor: seedSuggestionSource,
        isOrganizationMember: (scope) =>
            isCurrentOrganizationMember({ db, ...scope }),
        consumeRateLimit: createSeedSuggestionLimitConsumer({
            valkeyRef: queueValkeyRef,
            script: seedSuggestionRateLimitScript,
            logger: log,
            fallback:
                config.AI_SUGGESTIONS_SOURCE === "bedrock"
                    ? undefined
                    : {
                          generate: createInMemorySeedSuggestionRateLimiter(),
                          record_acceptance:
                              createInMemorySeedSuggestionRateLimiter({
                                  maxRequests:
                                      SEED_SUGGESTION_RATE_LIMITS.record_acceptance,
                              }),
                      },
        }),
        verifyChallenge: seedSuggestionTurnstile?.verify,
        usageTracker: seedSuggestionUsageTracker,
        logger: log,
    });
    return {
        seedSuggestionService,
        seedSuggestionsEnabled: seedSuggestionSource !== undefined,
    };
}
