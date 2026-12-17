import "dotenv/config";
import { hostname } from "node:os";
import { z } from "zod";
import {
    emailSiteOrigin,
    historicalEmailSiteOrigin,
} from "@/shared-backend/email/linkOrigin.js";
import {
    databaseConfigSchema,
    sharedConfigSchema,
} from "@/shared-backend/config.js";

const environmentBoolean = (defaultValue: boolean) =>
    z
        .enum(["true", "false"])
        .default(defaultValue ? "true" : "false")
        .transform((value) => value === "true");

const environmentSchema = z
    .object({
        ...databaseConfigSchema.shape,
        QUEUE_VALKEY_URL: sharedConfigSchema.shape.QUEUE_VALKEY_URL,
        AGORA_DEV_MODE: environmentBoolean(false),
        CONVERSATION_EMAIL_UPDATES_ENABLED: environmentBoolean(false),
        CONVERSATION_EMAIL_UPDATES_KILL_SWITCH: environmentBoolean(true),
        CONVERSATION_EMAIL_UPDATE_SES_REGION: z
            .string()
            .min(1)
            .default("eu-west-1"),
        CONVERSATION_EMAIL_UPDATE_EMAIL_FROM_ADDRESS: z.email().optional(),
        CONVERSATION_EMAIL_UPDATE_SES_CONFIGURATION_SET: z
            .string()
            .min(1)
            .optional(),
        CONVERSATION_EMAIL_UPDATE_PROVIDER: z
            .enum(["ses", "simulated"])
            .default("ses"),
        CONVERSATION_EMAIL_UPDATE_SIMULATOR_ENABLED: environmentBoolean(false),
        CONVERSATION_EMAIL_UPDATE_SIMULATOR_MODE: z
            .enum([
                "success",
                "retryable_rejected",
                "retryable_rejected_then_success",
                "permanent_rejected",
                "unknown",
            ])
            .default("success"),
        CONVERSATION_EMAIL_UPDATE_SIMULATOR_RETRYABLE_FAILURES: z.coerce
            .number()
            .int()
            .min(1)
            .max(10)
            .default(1),
        CONVERSATION_EMAIL_UPDATE_WORKER_ID: z
            .string()
            .min(1)
            .max(100)
            .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/)
            .default(`${hostname()}-${process.pid.toString()}`),
        CONVERSATION_EMAIL_UPDATE_WORKER_POLL_INTERVAL_MS: z.coerce
            .number()
            .int()
            .min(100)
            .default(30_000),
        CONVERSATION_EMAIL_UPDATE_WORKER_HEARTBEAT_INTERVAL_MS: z.coerce
            .number()
            .int()
            .min(60_000)
            .max(3_600_000)
            .default(60_000),
        CONVERSATION_EMAIL_UPDATE_WORKER_BATCH_SIZE: z.coerce
            .number()
            .int()
            .min(1)
            .max(1_000)
            .default(25),
        CONVERSATION_EMAIL_UPDATE_WORKER_CONCURRENCY: z.coerce
            .number()
            .int()
            .min(1)
            .max(100)
            .default(4),
        CONVERSATION_EMAIL_UPDATE_WORKER_SENDS_PER_SECOND: z.coerce
            .number()
            .positive()
            .max(1_000)
            .default(5),
        CONVERSATION_EMAIL_UPDATE_WORKER_LEASE_SECONDS: z.coerce
            .number()
            .int()
            .min(30)
            .max(3_600)
            .default(120),
        CONVERSATION_EMAIL_UPDATE_REQUEST_TIMEOUT_MS: z.coerce
            .number()
            .int()
            .min(1_000)
            .max(120_000)
            .default(20_000),
        CONVERSATION_EMAIL_UPDATE_SITE_BASE_URL: emailSiteOrigin.optional(),
        CONVERSATION_EMAIL_UPDATE_MANAGEMENT_SITE_BASE_URL:
            emailSiteOrigin.optional(),
        CONVERSATION_EMAIL_UPDATE_PREVIOUS_SITE_BASE_URL:
            historicalEmailSiteOrigin.optional(),
        CONVERSATION_EMAIL_UPDATE_WORKER_LOG_LEVEL: z
            .enum(["fatal", "error", "warn", "info", "debug", "trace"])
            .optional(),
    })
    .superRefine((value, ctx) => {
        const simulatedProvider =
            value.CONVERSATION_EMAIL_UPDATE_PROVIDER === "simulated";
        const deployed =
            value.NODE_ENV === "production" || value.NODE_ENV === "staging";
        if (deployed && value.AGORA_DEV_MODE)
            ctx.addIssue({
                code: "custom",
                path: ["AGORA_DEV_MODE"],
                message: "Development mode cannot run on staging or production",
            });
        if (
            value.CONVERSATION_EMAIL_UPDATE_SIMULATOR_ENABLED &&
            (value.NODE_ENV !== "development" || !value.AGORA_DEV_MODE)
        ) {
            ctx.addIssue({
                code: "custom",
                path: ["CONVERSATION_EMAIL_UPDATE_SIMULATOR_ENABLED"],
                message:
                    "The Email Updates simulator requires NODE_ENV=development and AGORA_DEV_MODE=true",
            });
        }
        if (
            simulatedProvider !==
            value.CONVERSATION_EMAIL_UPDATE_SIMULATOR_ENABLED
        ) {
            ctx.addIssue({
                code: "custom",
                path: ["CONVERSATION_EMAIL_UPDATE_PROVIDER"],
                message:
                    "The simulated provider and simulator enable flag must be selected together",
            });
        }
        if (
            simulatedProvider &&
            (value.CONVERSATION_EMAIL_UPDATE_EMAIL_FROM_ADDRESS !== undefined ||
                value.CONVERSATION_EMAIL_UPDATE_SES_CONFIGURATION_SET !==
                    undefined)
        ) {
            ctx.addIssue({
                code: "custom",
                path: ["CONVERSATION_EMAIL_UPDATE_PROVIDER"],
                message:
                    "Simulated and real SES configuration cannot be enabled together",
            });
        }
        if (!value.CONVERSATION_EMAIL_UPDATES_ENABLED) return;
        const required: (readonly [string, string | undefined])[] = [
            [
                "CONVERSATION_EMAIL_UPDATE_SITE_BASE_URL",
                value.CONVERSATION_EMAIL_UPDATE_SITE_BASE_URL,
            ],
        ];
        if (!simulatedProvider) {
            if (!deployed)
                ctx.addIssue({
                    code: "custom",
                    path: ["CONVERSATION_EMAIL_UPDATE_PROVIDER"],
                    message: "SES delivery requires staging or production",
                });
            required.push(
                [
                    "CONVERSATION_EMAIL_UPDATE_EMAIL_FROM_ADDRESS",
                    value.CONVERSATION_EMAIL_UPDATE_EMAIL_FROM_ADDRESS,
                ],
                [
                    "CONVERSATION_EMAIL_UPDATE_SES_CONFIGURATION_SET",
                    value.CONVERSATION_EMAIL_UPDATE_SES_CONFIGURATION_SET,
                ],
            );
        }
        for (const [path, configuredValue] of required) {
            if (configuredValue === undefined) {
                ctx.addIssue({
                    code: "custom",
                    path: [path],
                    message: `${path} is required when email updates are enabled`,
                });
            }
        }
        for (const key of [
            "CONVERSATION_EMAIL_UPDATE_SITE_BASE_URL",
            "CONVERSATION_EMAIL_UPDATE_MANAGEMENT_SITE_BASE_URL",
        ] as const) {
            const site = value[key];
            // Only the development simulator can render links for the local web clients.
            const localPreview =
                simulatedProvider &&
                (site === "http://localhost:5173" ||
                    site === "http://localhost:3200" ||
                    /^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/.test(site ?? ""));
            if (
                site !== undefined &&
                !localPreview &&
                URL.parse(site)?.protocol !== "https:"
            ) {
                ctx.addIssue({
                    code: "custom",
                    path: [key],
                    message:
                        "Conversation Email Updates require an HTTPS site URL",
                });
            }
        }
        if (
            value.CONVERSATION_EMAIL_UPDATE_REQUEST_TIMEOUT_MS >=
            value.CONVERSATION_EMAIL_UPDATE_WORKER_LEASE_SECONDS * 1_000
        ) {
            ctx.addIssue({
                code: "custom",
                path: ["CONVERSATION_EMAIL_UPDATE_REQUEST_TIMEOUT_MS"],
                message:
                    "The SES request timeout must be shorter than the lease",
            });
        }
    });

export function parseConversationEmailWorkerEnvironment(
    source: NodeJS.ProcessEnv,
): z.infer<typeof environmentSchema> {
    return environmentSchema.parse(source);
}

const environment = parseConversationEmailWorkerEnvironment(process.env);

export const databaseConfig = databaseConfigSchema.parse(environment);
export const queueValkeyUrl = environment.QUEUE_VALKEY_URL;

export interface ConversationEmailWorkerConfig {
    enabled: boolean;
    killSwitch: boolean;
    sesRegion: string;
    fromAddress: string | undefined;
    configurationSetName: string | undefined;
    provider: "ses" | "simulated";
    simulatorMode:
        | "success"
        | "retryable_rejected"
        | "retryable_rejected_then_success"
        | "permanent_rejected"
        | "unknown";
    simulatorRetryableFailures: number;
    workerId: string;
    pollIntervalMs: number;
    heartbeatIntervalMs: number;
    batchSize: number;
    concurrency: number;
    sendsPerSecond: number;
    leaseSeconds: number;
    requestTimeoutMs: number;
    siteBaseUrl: string | undefined;
    managementSiteBaseUrl?: string;
    previousSiteBaseUrl?: string;
}

export const workerConfig: ConversationEmailWorkerConfig = {
    enabled: environment.CONVERSATION_EMAIL_UPDATES_ENABLED,
    killSwitch: environment.CONVERSATION_EMAIL_UPDATES_KILL_SWITCH,
    sesRegion: environment.CONVERSATION_EMAIL_UPDATE_SES_REGION,
    fromAddress: environment.CONVERSATION_EMAIL_UPDATE_EMAIL_FROM_ADDRESS,
    configurationSetName:
        environment.CONVERSATION_EMAIL_UPDATE_SES_CONFIGURATION_SET,
    provider: environment.CONVERSATION_EMAIL_UPDATE_PROVIDER,
    simulatorMode: environment.CONVERSATION_EMAIL_UPDATE_SIMULATOR_MODE,
    simulatorRetryableFailures:
        environment.CONVERSATION_EMAIL_UPDATE_SIMULATOR_RETRYABLE_FAILURES,
    workerId: environment.CONVERSATION_EMAIL_UPDATE_WORKER_ID,
    pollIntervalMs:
        environment.CONVERSATION_EMAIL_UPDATE_WORKER_POLL_INTERVAL_MS,
    heartbeatIntervalMs:
        environment.CONVERSATION_EMAIL_UPDATE_WORKER_HEARTBEAT_INTERVAL_MS,
    batchSize: environment.CONVERSATION_EMAIL_UPDATE_WORKER_BATCH_SIZE,
    concurrency: environment.CONVERSATION_EMAIL_UPDATE_WORKER_CONCURRENCY,
    sendsPerSecond:
        environment.CONVERSATION_EMAIL_UPDATE_WORKER_SENDS_PER_SECOND,
    leaseSeconds: environment.CONVERSATION_EMAIL_UPDATE_WORKER_LEASE_SECONDS,
    requestTimeoutMs: environment.CONVERSATION_EMAIL_UPDATE_REQUEST_TIMEOUT_MS,
    siteBaseUrl: environment.CONVERSATION_EMAIL_UPDATE_SITE_BASE_URL,
    managementSiteBaseUrl:
        environment.CONVERSATION_EMAIL_UPDATE_MANAGEMENT_SITE_BASE_URL,
    previousSiteBaseUrl:
        environment.CONVERSATION_EMAIL_UPDATE_PREVIOUS_SITE_BASE_URL,
};

export const runtimeConfig = {
    environment: environment.NODE_ENV,
    workerId: environment.CONVERSATION_EMAIL_UPDATE_WORKER_ID,
    logLevel:
        environment.CONVERSATION_EMAIL_UPDATE_WORKER_LOG_LEVEL ??
        (environment.NODE_ENV === "development" ? "debug" : "info"),
};
