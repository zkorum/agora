import "dotenv/config"; // this loads .env values in process.env
import "./runtimeProviders.js";
import { z } from "zod";
import {
    emailSiteOrigin,
    historicalEmailSiteOrigin,
} from "./shared-backend/email/linkOrigin.js";
import { organizationInvitationSesSettingsSchema } from "./service/organizationInvitationEmailConfig.js";
import Fastify from "fastify";
import { zodDidWeb } from "./shared/types/zod.js";
import {
    activePhoneAuthModeSchema,
    phoneAuthModeSchema,
} from "./shared/types/phone-auth.js";
import {
    phoneCountrySchema,
    phoneCountryPolicySchema,
    defaultPhoneAuthenticationCountries,
    defaultPhoneRegistrationCountries,
} from "./shared/types/phone-country-policy.js";
import { sharedConfigSchema } from "./shared-backend/config.js";
import { createApiLogPrivacy } from "./logging/privacy.js";
import {
    getDefaultPhoneSmsCostCents,
    phoneSmsCostOverridesSchema,
} from "./service/phoneSmsPricing.js";
import { seedSuggestionSourceNames } from "./service/seedSuggestionSourceName.js";
import { mistralLarge3, qwen3 } from "./service/aiPricing.js";
import { PROJECT_DOCUMENT_MAX_URL_EXPIRY_SECONDS } from "./service/projectDocumentPolicy.js";

export type Environment = "development" | "production" | "staging" | "test";

const defaultPort = 8080;
const environmentBoolean = (defaultValue: boolean) =>
    z
        .enum(["true", "false"])
        .default(defaultValue ? "true" : "false")
        .transform((value) => value === "true");

const turnstileHostnamesSchema = z
    .array(z.string().regex(/^[A-Za-z0-9][A-Za-z0-9.-]*$/))
    .nonempty();

const countryListSchema = z
    .string()
    .transform((value) =>
        value.trim() === ""
            ? []
            : value.split(",").map((country) => country.trim()),
    )
    .pipe(z.array(phoneCountrySchema));

const baseConfigSchema = sharedConfigSchema.extend({
    AGORA_SIMULATION_ID: z.uuid().optional(),
    AGORA_SIMULATION_DETECTION: z.enum(["success", "error"]).optional(),
    AGORA_OTP_INBOX: z.string().startsWith("/").optional(),
    API_LOG_LEVEL: z
        .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
        .default("info"),
    API_LOG_SQL_QUERIES: environmentBoolean(false),
    API_RANKING_PERFORMANCE_ENABLED: environmentBoolean(false),
    CORS_ORIGIN_LIST: z
        .string()
        .transform((value) =>
            value.split(",").map((item) => {
                return item.trim();
            }),
        )
        .pipe(z.string().array()),
    PORT: z.coerce.number().int().nonnegative().default(defaultPort),
    MODE: z.enum(["web", "capacitor", "test"]).default("web"),
    IMAGES_SERVICE_BASE_URL: z
        .url()
        .default("https://staging.agoracitizen.app/images/"),
    MANAGED_MEDIA_S3_BUCKET: z.string().min(1).optional(),
    MANAGED_MEDIA_S3_REGION: z.string().min(1).optional(),
    SERVER_URL_DEV: z
        .url()
        .default(`http://localhost:${defaultPort.toString()}`),
    SERVER_URL_STAGING: z.url().default(`https://staging.agoracitizen.app`),
    SERVER_URL_PROD: z.url().default(`https://www.agoracitizen.app`),
    SERVER_DID_DEV: zodDidWeb.default(
        `did:web:localhost%3A${defaultPort.toString()}`,
    ),
    SERVER_DID_STAGING: zodDidWeb.default(`did:web:staging.agoracitizen.app`),
    SERVER_DID_PROD: zodDidWeb.default(`did:web:agoracitizen.app`),
    EMAIL_OTP_MAX_ATTEMPT_AMOUNT: z.number().int().min(1).max(5).default(3),
    EMAIL_OTP_DESTINATION_MAX_WRONG_GUESSES: z.coerce
        .number()
        .int()
        .min(5)
        .max(100)
        .default(10),
    THROTTLE_SMS_SECONDS_INTERVAL: z.coerce.number().int().min(30).default(30),
    MINUTES_BEFORE_SMS_OTP_EXPIRY: z.coerce
        .number()
        .int()
        .min(3)
        .max(60)
        .default(10),
    PHONE_AUTH_MODE: phoneAuthModeSchema.default("enabled"),
    PHONE_AUTH_ALLOWED_COUNTRIES: countryListSchema.prefault(
        defaultPhoneAuthenticationCountries.join(","),
    ),
    PHONE_REGISTRATION_ALLOWED_COUNTRIES: countryListSchema.prefault(
        defaultPhoneRegistrationCountries.join(","),
    ),
    PHONE_SMS_COST_CENTS_BY_COUNTRY: z
        .string()
        .default("{}")
        .transform((value, ctx) => {
            try {
                const parsed: unknown = JSON.parse(value);
                return parsed;
            } catch {
                ctx.addIssue({
                    code: "custom",
                    message: "SMS cost overrides must be a JSON object",
                });
                return z.NEVER;
            }
        })
        .pipe(phoneSmsCostOverridesSchema),
    PHONE_LOGIN_ONLY_RESPONSE_MIN_MS: z.coerce
        .number()
        .int()
        .min(0)
        .max(10000)
        .default(2000),
    PHONE_LOGIN_ONLY_RESPONSE_JITTER_MS: z.coerce
        .number()
        .int()
        .min(0)
        .max(5000)
        .default(500),
    TWILIO_ACCOUNT_SID: z.string().min(1).optional(),
    TWILIO_AUTH_TOKEN: z.string().min(1).optional(),
    TWILIO_SERVICE_SID: z.string().min(1).optional(),
    TURNSTILE_ENABLED: environmentBoolean(false),
    TURNSTILE_SECRET_KEY: z.string().trim().min(1).optional(),
    TURNSTILE_ALLOWED_HOSTNAMES: z
        .string()
        .transform((value) => value.split(",").map((item) => item.trim()))
        .pipe(turnstileHostnamesSchema)
        .optional(),
    PHONE_TURNSTILE_ENABLED: z.never().optional(),
    PHONE_TURNSTILE_SECRET_KEY: z.never().optional(),
    PHONE_TURNSTILE_ALLOWED_HOSTNAMES: z.never().optional(),
    PHONE_SMS_BUDGET_ALERT_EMAIL: z.email().optional(),
    TEST_CODE: z.coerce.number().int().min(0).max(999999).default(0),
    SPECIALLY_AUTHORIZED_PHONES: z.string().min(1).optional(),
    THROTTLE_EMAIL_SECONDS_INTERVAL: z.number().int().min(5).default(10),
    MINUTES_BEFORE_EMAIL_OTP_EXPIRY: z
        .number()
        .int()
        .min(3)
        .max(60)
        .default(10),
    AWS_SES_REGION: z.string().default("eu-west-1"),
    ORGANIZATION_DELETION_SIGNING_KEY: z
        .string()
        .regex(/^[a-fA-F0-9]{64}$/)
        .optional(),
    ...organizationInvitationSesSettingsSchema.partial().shape,
    ORGANIZATION_INVITATION_EMAIL_MODE: z
        .enum(["disabled", "mock", "ses"])
        .default("disabled"),
    ORGANIZATION_INVITATION_EMAIL_KILL_SWITCH: environmentBoolean(false),
    ORGANIZATION_INVITATION_PAUSE_FILE: z.string().startsWith("/").optional(),
    EMAIL_FROM_ADDRESS: z
        .email()
        .default("noreply@notify.agoracitizen.network"),
    CONVERSATION_EMAIL_UPDATE_EXPECTED_SNS_TOPIC_ARN: z
        .string()
        .regex(/^arn:aws(?:-us-gov|-cn)?:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9-_]+$/)
        .optional(),
    CONVERSATION_EMAIL_UPDATE_SES_CONFIGURATION_SET: z
        .string()
        .min(1)
        .optional(),
    CONVERSATION_EMAIL_UPDATE_SITE_BASE_URL: emailSiteOrigin.optional(),
    CONVERSATION_EMAIL_UPDATE_MANAGEMENT_SITE_BASE_URL:
        emailSiteOrigin.optional(),
    CONVERSATION_EMAIL_UPDATE_PREVIOUS_SITE_BASE_URL:
        historicalEmailSiteOrigin.optional(),
    CONVERSATION_EMAIL_UPDATES_ENABLED: environmentBoolean(false),
    CONVERSATION_EMAIL_UPDATES_KILL_SWITCH: environmentBoolean(true),
    CONVERSATION_EMAIL_UPDATE_SNS_SIMULATOR_ENABLED: environmentBoolean(false),
    SPECIALLY_AUTHORIZED_EMAILS: z.string().min(1).optional(),
    SESSION_LIFETIME_DAYS: z.coerce.number().int().min(1).default(30),
    SESSION_REFRESH_THRESHOLD_DAYS: z.coerce.number().int().min(1).default(7),
    PEPPERS: z
        .string()
        .transform((value) =>
            value.split(",").map((item) => {
                return item.trim();
            }),
        )
        .pipe(z.string().min(16).array().nonempty()),
    VERIFICATOR_SVC_BASE_URL: z.url(),
    BASE_EVENT_ID: z.string().min(20).default("63957849393154643868"),
    REACHER_BASE_URL: z.url().optional(),
    VOTE_NOTIF_MILESTONES: z
        .string()
        .default(
            "1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000, 2500000, 5000000, 10000000",
        )
        .transform((value) => value.split(","))
        .pipe(
            z
                .array(
                    z
                        .string()
                        .trim()
                        .regex(/^\d+$/)
                        .transform(Number)
                        .pipe(z.int32().positive()),
                )
                .nonempty(),
        )
        .transform((thresholds) =>
            [...new Set(thresholds)].sort((a, b) => b - a),
        ),
    // Private storage for activity exports
    EXPORT_CONVOS_AWS_S3_REGION: z.string().optional(),
    EXPORT_CONVOS_AWS_S3_BUCKET_NAME: z.string().optional(),
    EXPORT_CONVOS_EXPIRY_DAYS: z.coerce
        .number()
        .int()
        .min(1)
        .max(30)
        .default(30), // Export file expiry
    EXPORT_CONVOS_COOLDOWN_SECONDS: z.coerce.number().int().min(0).default(120), // Cooldown between exports for the same user and conversation
    EXPORT_CONVOS_S3_PRESIGNED_URL_EXPIRY_SECONDS: z.coerce
        .number()
        .int()
        .min(60)
        .default(300),
    EXPORT_CONVOS_ENABLED: z
        .string()
        .default("true")
        .transform((value, ctx) => {
            if (value.toLowerCase().trim() === "true") {
                return true;
            } else if (value.toLowerCase().trim() === "false") {
                return false;
            } else {
                ctx.addIssue({
                    code: "custom",
                    message: "Value must be true or false",
                });
                return z.NEVER;
            }
        }),
    PROJECT_DOCUMENTS_AWS_S3_REGION: z.string().optional(),
    PROJECT_DOCUMENTS_AWS_S3_BUCKET_NAME: z.string().optional(),
    PROJECT_DOCUMENTS_S3_PRESIGNED_URL_EXPIRY_SECONDS: z.coerce
        .number()
        .int()
        .min(60)
        .max(PROJECT_DOCUMENT_MAX_URL_EXPIRY_SECONDS)
        .default(300),
    IS_MAXDIFF_GITHUB_ORG_ONLY: z
        .string()
        .default("true")
        .transform((value, ctx) => {
            if (value.toLowerCase().trim() === "true") {
                return true;
            } else if (value.toLowerCase().trim() === "false") {
                return false;
            } else {
                ctx.addIssue({
                    code: "custom",
                    message: "Value must be true or false",
                });
                return z.NEVER;
            }
        }),
    MAXDIFF_GITHUB_ALLOWED_ORGS: z.string().default(""), // Comma-separated org names allowed to use GitHub connector when posting as org.
    MAXDIFF_GITHUB_ALLOWED_USERS: z.string().default(""), // Comma-separated user IDs allowed to use GitHub connector when posting as user.
    GITHUB_WEBHOOK_SECRET: z.string().optional(), // HMAC secret for verifying GitHub webhook payloads
    GITHUB_ACCESS_TOKEN: z.string().optional(), // GitHub personal access token for API calls (sync endpoint)
    IS_ORG_IMPORT_ONLY: z
        .string()
        .default("false")
        .transform((value, ctx) => {
            if (value.toLowerCase().trim() === "true") {
                return true;
            } else if (value.toLowerCase().trim() === "false") {
                return false;
            } else {
                ctx.addIssue({
                    code: "custom",
                    message: "Value must be true or false",
                });
                return z.NEVER;
            }
        }),
    IMPORT_ALLOWED_ORGS: z.string().default(""), // Comma-separated org names allowed to import conversations when posting as org (empty = all orgs allowed)
    IMPORT_ALLOWED_USERS: z.string().default(""), // Comma-separated user IDs allowed to import conversations when posting as user (empty = all users allowed)
    // AI seed suggestions on the "Add Seed Statements" page. Off by default.
    AI_SUGGESTIONS_ENABLED: environmentBoolean(false),
    GATHERING_TO_POLIS_ENABLED: environmentBoolean(true),
    GATHERING_TO_POLIS_PROVIDER: z
        .enum(["bedrock", "simulated"])
        .default("bedrock"),
    GATHERING_TO_POLIS_CHECK_MODEL: z
        .string()
        .trim()
        .min(1)
        .default(qwen3.model),
    // Where suggestions come from: "bedrock" (the real model, with the AWS credentials
    // of the process) or "simulated" (canned answers with no model call, for tests).
    AI_SUGGESTIONS_SOURCE: z.enum(seedSuggestionSourceNames).default("bedrock"),
    AI_SUGGESTIONS_BEDROCK_REGION: z
        .string()
        .trim()
        .min(1)
        .default(mistralLarge3.region),
    AI_SUGGESTIONS_BEDROCK_MODEL_ID: z
        .string()
        .trim()
        .min(1)
        .default(mistralLarge3.model),
    AI_SUGGESTIONS_TEMPERATURE: z.coerce.number().min(0).max(1.5).default(0.3),
    AI_SUGGESTIONS_TIMEOUT_MS: z.coerce
        .number()
        .int()
        .min(1000)
        .max(60_000)
        .default(30_000),
    AI_SUGGESTIONS_PROMPT: z.string().trim().min(1).optional(),
    // CSV Import buffer configuration
    IMPORT_BUFFER_MAX_BATCH_SIZE: z.coerce
        .number()
        .int()
        .nonnegative()
        .default(4), // Max imports to take from queue per flush (0 = disable imports)
    IMPORT_BUFFER_MAX_CONCURRENCY: z.coerce.number().int().min(1).default(2), // Max imports to process in parallel
    IMPORT_BUFFER_FLUSH_INTERVAL_MS: z.coerce
        .number()
        .int()
        .min(100)
        .default(1000), // Flush interval in ms
    IMPORT_BUFFER_STALE_THRESHOLD_MS: z.coerce
        .number()
        .int()
        .min(30000)
        .default(300000), // 5 minutes - mark "processing" imports as failed after this
    IMPORT_BUFFER_STALE_CLEANUP_EVERY_N_FLUSHES: z.coerce
        .number()
        .int()
        .min(1)
        .default(60), // Run stale cleanup every N flushes (~1 minute at 1s flush)
    // Vote buffer configuration (batches votes to reduce DB contention)
    VOTE_BUFFER_FLUSH_INTERVAL_MS: z.coerce
        .number()
        .int()
        .min(100)
        .default(1000), // Flush interval in ms
    VOTE_BUFFER_VALKEY_BATCH_LIMIT: z.coerce
        .number()
        .int()
        .min(1)
        .default(5000), // Max votes to fetch from Valkey per flush
    VOTE_BUFFER_STALL_WARNING_MS: z.coerce
        .number()
        .int()
        .min(100)
        .max(2_147_483_647) // Larger Node timer delays overflow to 1 ms.
        .default(30000),
});

export const configSchema = baseConfigSchema.superRefine((value, ctx) => {
    if (
        (value.GITHUB_WEBHOOK_SECRET === undefined) !==
        (value.GITHUB_ACCESS_TOKEN === undefined)
    )
        ctx.addIssue({
            code: "custom",
            message:
                "GITHUB_WEBHOOK_SECRET and GITHUB_ACCESS_TOKEN must both be set or both be unset",
        });
    if (value.AGORA_SIMULATION_DETECTION && !value.AGORA_SIMULATION_ID)
        ctx.addIssue({
            code: "custom",
            message: "Local detection requires an isolated simulation",
        });
    if (
        (value.AGORA_OTP_INBOX || value.AGORA_SIMULATION_ID) &&
        value.NODE_ENV !== "development" &&
        value.NODE_ENV !== "test"
    ) {
        ctx.addIssue({
            code: "custom",
            message: "Local OTP capture requires development or test",
        });
    }
    if (value.AGORA_SIMULATION_ID) {
        const db = URL.parse(value.CONNECTION_STRING ?? "");
        const localOrigin = /^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/;
        const api = `http://127.0.0.1:${String(value.PORT)}`;
        const database = `agora_sim_${value.AGORA_SIMULATION_ID.replaceAll("-", "")}`;
        if (
            !value.AGORA_OTP_INBOX ||
            db?.protocol !== "postgres:" ||
            db.hostname !== "127.0.0.1" ||
            !db.port ||
            db.search ||
            db.hash ||
            db.pathname !== `/${database}` ||
            value.SERVER_URL_DEV !== api ||
            value.VERIFICATOR_SVC_BASE_URL !== api ||
            value.IMAGES_SERVICE_BASE_URL !== `${api}/images/` ||
            value.CORS_ORIGIN_LIST.length !== 1 ||
            !localOrigin.test(value.CORS_ORIGIN_LIST[0]) ||
            value.CONNECTION_STRING_READ !== value.CONNECTION_STRING ||
            value.QUEUE_VALKEY_URL?.host !== "127.0.0.1" ||
            value.AWS_SECRET_ID ||
            value.AWS_SECRET_ID_READ ||
            value.TWILIO_ACCOUNT_SID ||
            value.SPECIALLY_AUTHORIZED_EMAILS ||
            value.SPECIALLY_AUTHORIZED_PHONES ||
            value.TEST_CODE !== 0 ||
            value.ORGANIZATION_INVITATION_EMAIL_MODE === "ses" ||
            value.AI_SUGGESTIONS_SOURCE !== "simulated" ||
            (value.GATHERING_TO_POLIS_ENABLED &&
                value.GATHERING_TO_POLIS_PROVIDER !== "simulated") ||
            !localOrigin.test(value.REACHER_BASE_URL ?? "") ||
            (value.MANAGED_MEDIA_S3_BUCKET !== undefined &&
                (value.MANAGED_MEDIA_S3_BUCKET !== "agora-workshop-media" ||
                    process.env.AWS_ENDPOINT_URL_S3 !==
                        value.REACHER_BASE_URL)) ||
            value.GOOGLE_APPLICATION_CREDENTIALS ||
            value.GOOGLE_CLOUD_SERVICE_ACCOUNT_AWS_SECRET_KEY ||
            value.EXPORT_CONVOS_ENABLED ||
            value.PROJECT_DOCUMENTS_AWS_S3_BUCKET_NAME
        ) {
            ctx.addIssue({
                code: "custom",
                message: "Simulation requires an isolated local stack",
            });
        }
    }
    if (
        value.TURNSTILE_ENABLED &&
        (value.TURNSTILE_SECRET_KEY === undefined ||
            value.TURNSTILE_ALLOWED_HOSTNAMES === undefined)
    ) {
        ctx.addIssue({
            code: "custom",
            path: ["TURNSTILE_ENABLED"],
            message: "Turnstile requires a secret key and allowed hostnames",
        });
    }
    for (const country of value.PHONE_AUTH_ALLOWED_COUNTRIES) {
        if (
            value.PHONE_SMS_COST_CENTS_BY_COUNTRY[country] === undefined &&
            getDefaultPhoneSmsCostCents(country) === undefined
        ) {
            ctx.addIssue({
                code: "custom",
                path: ["PHONE_SMS_COST_CENTS_BY_COUNTRY", country],
                message:
                    "Every supported SMS destination needs a reviewed cost estimate",
            });
        }
    }
    const hasTwilioAccountSid = value.TWILIO_ACCOUNT_SID !== undefined;
    const hasTwilioAuthToken = value.TWILIO_AUTH_TOKEN !== undefined;
    const hasTwilioServiceSid = value.TWILIO_SERVICE_SID !== undefined;
    const hasAnyTwilioConfiguration =
        hasTwilioAccountSid || hasTwilioAuthToken || hasTwilioServiceSid;
    const hasCompleteTwilioConfiguration =
        hasTwilioAccountSid && hasTwilioAuthToken && hasTwilioServiceSid;

    if (hasAnyTwilioConfiguration && !hasCompleteTwilioConfiguration) {
        ctx.addIssue({
            code: "custom",
            path: ["TWILIO_ACCOUNT_SID"],
            message:
                "TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_SERVICE_SID must either all be set or all be unset",
        });
    } else if (
        value.NODE_ENV === "production" &&
        value.PHONE_AUTH_MODE !== "disabled" &&
        !hasCompleteTwilioConfiguration
    ) {
        ctx.addIssue({
            code: "custom",
            path: ["PHONE_AUTH_MODE"],
            message: `Complete Twilio configuration is required when PHONE_AUTH_MODE is ${value.PHONE_AUTH_MODE} in production`,
        });
    }

    if (
        value.NODE_ENV === "production" &&
        value.TURNSTILE_ENABLED &&
        [
            "1x0000000000000000000000000000000AA",
            "2x0000000000000000000000000000000AA",
            "3x0000000000000000000000000000000AA",
        ].includes(value.TURNSTILE_SECRET_KEY ?? "")
    ) {
        ctx.addIssue({
            code: "custom",
            path: ["TURNSTILE_SECRET_KEY"],
            message:
                "Cloudflare Turnstile test secrets cannot enforce production challenges",
        });
    }

    if (
        (value.NODE_ENV === "production" || value.NODE_ENV === "staging") &&
        (value.SPECIALLY_AUTHORIZED_PHONES !== undefined ||
            value.SPECIALLY_AUTHORIZED_EMAILS !== undefined ||
            value.TEST_CODE !== 0)
    ) {
        ctx.addIssue({
            code: "custom",
            path: ["TEST_CODE"],
            message:
                "TEST_CODE, SPECIALLY_AUTHORIZED_PHONES, and SPECIALLY_AUTHORIZED_EMAILS require development or test",
        });
    }

    if (
        value.GATHERING_TO_POLIS_PROVIDER === "simulated" &&
        value.NODE_ENV !== "development" &&
        value.NODE_ENV !== "test"
    ) {
        ctx.addIssue({
            code: "custom",
            path: ["GATHERING_TO_POLIS_PROVIDER"],
            message:
                "Simulated Mapping generation requires development or test mode",
        });
    }
    if (
        (value.NODE_ENV === "production" || value.NODE_ENV === "staging") &&
        value.AI_SUGGESTIONS_SOURCE !== "bedrock"
    ) {
        ctx.addIssue({
            code: "custom",
            path: ["AI_SUGGESTIONS_SOURCE"],
            message:
                "AI_SUGGESTIONS_SOURCE must be bedrock outside development and tests",
        });
    }

    if (
        value.NODE_ENV === "production" &&
        (value.AI_SUGGESTIONS_ENABLED || value.GATHERING_TO_POLIS_ENABLED)
    ) {
        if (!value.TURNSTILE_ENABLED) {
            ctx.addIssue({
                code: "custom",
                path: ["TURNSTILE_ENABLED"],
                message: "Production AI suggestions require Turnstile",
            });
        }
        if (
            value.AI_SUGGESTIONS_ENABLED &&
            value.QUEUE_VALKEY_URL === undefined
        ) {
            ctx.addIssue({
                code: "custom",
                path: ["QUEUE_VALKEY_URL"],
                message:
                    "Production AI suggestions require Valkey for cross-instance rate limits",
            });
        }
    }

    if (value.SESSION_REFRESH_THRESHOLD_DAYS >= value.SESSION_LIFETIME_DAYS) {
        ctx.addIssue({
            code: "custom",
            path: ["SESSION_REFRESH_THRESHOLD_DAYS"],
            message:
                "SESSION_REFRESH_THRESHOLD_DAYS must be less than SESSION_LIFETIME_DAYS",
        });
    }
    if (value.ORGANIZATION_INVITATION_EMAIL_MODE === "mock") {
        if (
            process.env.NODE_ENV === undefined ||
            (value.NODE_ENV !== "development" && value.NODE_ENV !== "staging")
        ) {
            ctx.addIssue({
                code: "custom",
                path: ["ORGANIZATION_INVITATION_EMAIL_MODE"],
                message:
                    "Mock organization invitation delivery requires development or staging",
            });
        }
        if (value.ORGANIZATION_INVITATION_FRONTEND_ORIGIN === undefined) {
            ctx.addIssue({
                code: "custom",
                path: ["ORGANIZATION_INVITATION_FRONTEND_ORIGIN"],
                message:
                    "Mock organization invitation delivery requires a trusted HTTPS frontend origin",
            });
        }
    }
    if (
        value.NODE_ENV === "production" &&
        value.ORGANIZATION_INVITATION_EMAIL_MODE !== "ses"
    ) {
        ctx.addIssue({
            code: "custom",
            path: ["ORGANIZATION_INVITATION_EMAIL_MODE"],
            message:
                "Production requires ORGANIZATION_INVITATION_EMAIL_MODE=ses",
        });
    }
    if (value.ORGANIZATION_INVITATION_EMAIL_MODE === "ses") {
        const settings =
            organizationInvitationSesSettingsSchema.safeParse(value);
        if (!settings.success) {
            for (const { path } of settings.error.issues) {
                ctx.addIssue({
                    code: "custom",
                    path,
                    message:
                        "Required for SES organization invitation delivery",
                });
            }
        } else {
            const { ORGANIZATION_INVITATION_SNS_TOPIC_ARN: topic } =
                settings.data;
            const [, , , region, account] = topic.split(":");
            if (
                region !== settings.data.ORGANIZATION_INVITATION_SES_REGION ||
                account !== settings.data.ORGANIZATION_INVITATION_SES_ACCOUNT_ID
            ) {
                ctx.addIssue({
                    code: "custom",
                    path: ["ORGANIZATION_INVITATION_SNS_TOPIC_ARN"],
                    message:
                        "Use an SNS topic in the configured invitation SES account and region",
                });
            }
            const updatesTopic =
                value.CONVERSATION_EMAIL_UPDATE_EXPECTED_SNS_TOPIC_ARN;
            if (topic === updatesTopic) {
                ctx.addIssue({
                    code: "custom",
                    path: ["ORGANIZATION_INVITATION_SNS_TOPIC_ARN"],
                    message:
                        "Organization invitations and Conversation Email Updates require distinct SNS topics",
                });
            }
            // SES configuration sets publish to every configured destination.
            // Distinct topics alone cannot separate events from the same set.
            if (
                updatesTopic?.startsWith(`arn:aws:sns:${region}:${account}:`) &&
                settings.data.ORGANIZATION_INVITATION_SES_CONFIGURATION_SET ===
                    value.CONVERSATION_EMAIL_UPDATE_SES_CONFIGURATION_SET
            ) {
                ctx.addIssue({
                    code: "custom",
                    path: ["ORGANIZATION_INVITATION_SES_CONFIGURATION_SET"],
                    message:
                        "Organization invitations and Conversation Email Updates require distinct SES configuration sets in the same account and region",
                });
            }
        }
    }
    if (
        value.CONVERSATION_EMAIL_UPDATE_SNS_SIMULATOR_ENABLED &&
        value.NODE_ENV !== "development"
    ) {
        ctx.addIssue({
            code: "custom",
            path: ["CONVERSATION_EMAIL_UPDATE_SNS_SIMULATOR_ENABLED"],
            message:
                "The Conversation Email Updates SNS simulator is development-only",
        });
    }
});

export const config = configSchema.parse(process.env);
export const organizationInvitationSesSettings =
    config.ORGANIZATION_INVITATION_EMAIL_MODE === "ses"
        ? organizationInvitationSesSettingsSchema.parse(config)
        : undefined;
export const phoneCountryPolicy = phoneCountryPolicySchema.parse({
    authenticationCountries: config.PHONE_AUTH_ALLOWED_COUNTRIES,
    registrationCountries: config.PHONE_REGISTRATION_ALLOWED_COUNTRIES,
});
const turnstileConfigSchema = z.discriminatedUnion("enabled", [
    z.object({ enabled: z.literal(false) }),
    z.object({
        enabled: z.literal(true),
        secretKey: z.string().min(1),
        allowedHostnames: turnstileHostnamesSchema,
    }),
]);
export const turnstileConfig = turnstileConfigSchema.parse(
    config.TURNSTILE_ENABLED
        ? {
              enabled: true,
              secretKey: config.TURNSTILE_SECRET_KEY,
              allowedHostnames: config.TURNSTILE_ALLOWED_HOSTNAMES,
          }
        : { enabled: false },
);
const phoneAuthConfigSchema = z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("disabled") }).strict(),
    z
        .object({
            mode: activePhoneAuthModeSchema,
            delivery: z.discriminatedUnion("type", [
                z
                    .object({
                        type: z.literal("local"),
                        testCode: z.number().int().min(0).max(999999),
                        speciallyAuthorizedPhones: z.array(z.string()),
                    })
                    .strict(),
                z
                    .object({
                        type: z.literal("twilio"),
                        accountSid: z.string().min(1),
                        authToken: z.string().min(1),
                        serviceSid: z.string().min(1),
                    })
                    .strict(),
            ]),
        })
        .strict(),
]);

export type PhoneAuthConfig = z.infer<typeof phoneAuthConfigSchema>;

export const phoneAuthConfig = phoneAuthConfigSchema.parse(
    config.PHONE_AUTH_MODE === "disabled" || config.NODE_ENV === "staging"
        ? { mode: "disabled" }
        : config.NODE_ENV === "production"
          ? {
                mode: config.PHONE_AUTH_MODE,
                delivery: {
                    type: "twilio",
                    accountSid: config.TWILIO_ACCOUNT_SID,
                    authToken: config.TWILIO_AUTH_TOKEN,
                    serviceSid: config.TWILIO_SERVICE_SID,
                },
            }
          : {
                mode: config.PHONE_AUTH_MODE,
                delivery: {
                    type: "local",
                    testCode: config.TEST_CODE,
                    speciallyAuthorizedPhones:
                        config.SPECIALLY_AUTHORIZED_PHONES === undefined
                            ? []
                            : config.SPECIALLY_AUTHORIZED_PHONES.replace(
                                  /\s/g,
                                  "",
                              ).split(","),
                },
            },
);
function envToLogger(env: Environment) {
    switch (env) {
        case "development":
        case "test":
            return {
                level: config.API_LOG_LEVEL,
                transport: {
                    target: "pino-pretty",
                    options: {
                        translateTime: "HH:MM:ss Z",
                        ignore: "pid,hostname",
                    },
                },
            };
        case "production":
        case "staging":
            return { level: config.API_LOG_LEVEL };
    }
}

const logPrivacy = createApiLogPrivacy(new URL("./", import.meta.url));

export const server = Fastify({
    requestIdHeader: false,
    logger: {
        base: { service: "api", environment: config.NODE_ENV },
        ...envToLogger(config.NODE_ENV),
        ...logPrivacy.options,
    },
    // Production traffic arrives from the private nginx container. Public
    // peers remain untrusted, so their forwarding headers are ignored.
    trustProxy: ["loopback", "uniquelocal"],
});

logPrivacy.registerRoutes(server);

export const log = server.log;
