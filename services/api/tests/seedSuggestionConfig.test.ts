import { describe, expect, it } from "vitest";
import { configSchema } from "../src/app.js";

const production = {
    NODE_ENV: "production",
    GATHERING_TO_POLIS_ENABLED: "false",
    PHONE_AUTH_MODE: "disabled",
    CORS_ORIGIN_LIST: "https://www.agoracitizen.app",
    PEPPERS: "synthetic-test-pepper",
    VERIFICATOR_SVC_BASE_URL: "https://verificator.example.invalid",
    ORGANIZATION_INVITATION_EMAIL_MODE: "ses",
    ORGANIZATION_INVITATION_FRONTEND_ORIGIN: "https://app.example.invalid",
    ORGANIZATION_INVITATION_SES_REGION: "eu-west-1",
    ORGANIZATION_INVITATION_SES_ACCOUNT_ID: "123456789012",
    ORGANIZATION_INVITATION_SES_FROM_ADDRESS: "invite@example.invalid",
    ORGANIZATION_INVITATION_SES_CONFIGURATION_SET: "invitations",
    ORGANIZATION_INVITATION_SNS_TOPIC_ARN:
        "arn:aws:sns:eu-west-1:123456789012:invitations",
    ORGANIZATION_INVITATION_SUPPRESSION_KEY: "ab".repeat(32),
};

describe("AI suggestions production configuration", () => {
    it("rejects simulated generation even when the feature is disabled", () => {
        expect(
            configSchema.safeParse({
                ...production,
                AI_SUGGESTIONS_SOURCE: "simulated",
            }).success,
        ).toBe(false);
    });
    it("requires Turnstile and shared rate-limit storage when enabled", () => {
        const result = configSchema.safeParse({
            ...production,
            AI_SUGGESTIONS_ENABLED: "true",
        });
        expect(result.success).toBe(false);
        if (!result.success)
            expect(result.error.issues.map((issue) => issue.path[0])).toEqual(
                expect.arrayContaining([
                    "TURNSTILE_ENABLED",
                    "QUEUE_VALKEY_URL",
                ]),
            );
    });
    it("accepts production Bedrock with real challenge settings and Valkey", () => {
        const result = configSchema.safeParse({
            ...production,
            AI_SUGGESTIONS_ENABLED: "true",
            TURNSTILE_ENABLED: "true",
            TURNSTILE_SECRET_KEY: "production-secret",
            TURNSTILE_ALLOWED_HOSTNAMES: "www.agoracitizen.app",
            QUEUE_VALKEY_URL: "valkey://localhost:6379",
        });
        expect(result.success).toBe(true);
    });
    it("requires Turnstile by default unless Gathering generation is disabled", () => {
        expect(configSchema.parse(production)).toMatchObject({
            GATHERING_TO_POLIS_ENABLED: false,
            GATHERING_TO_POLIS_MODEL: "us.amazon.ergo-1.0",
            GATHERING_TO_POLIS_CHECK_MODEL: "us.amazon.ergo-1.0",
            AI_SUGGESTIONS_BEDROCK_MODEL_ID:
                "mistral.mistral-large-3-675b-instruct",
        });
        const result = configSchema.safeParse({
            ...production,
            GATHERING_TO_POLIS_ENABLED: undefined,
        });
        expect(result.error?.issues).toContainEqual(
            expect.objectContaining({ path: ["TURNSTILE_ENABLED"] }),
        );
    });
    it("rejects empty model settings and old phone-only variable names", () => {
        for (const invalid of [
            { AI_SUGGESTIONS_BEDROCK_REGION: " " },
            { AI_SUGGESTIONS_BEDROCK_MODEL_ID: "" },
            { GATHERING_TO_POLIS_MODEL: " " },
            { GATHERING_TO_POLIS_CHECK_MODEL: " " },
            { PHONE_TURNSTILE_ENABLED: "true" },
        ]) {
            expect(
                configSchema.safeParse({ ...production, ...invalid }).success,
            ).toBe(false);
        }
    });
});
