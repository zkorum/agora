import { describe, expect, it } from "vitest";
import { parseConversationEmailWorkerEnvironment } from "./config.js";

const baseEnvironment: NodeJS.ProcessEnv = {
    NODE_ENV: "development",
    AGORA_DEV_MODE: "true",
    CONVERSATION_EMAIL_UPDATES_ENABLED: "true",
    CONVERSATION_EMAIL_UPDATES_KILL_SWITCH: "false",
    CONVERSATION_EMAIL_UPDATE_SITE_BASE_URL: "https://localhost.example",
};

describe("Conversation Email Updates simulator configuration", () => {
    it("cannot send real email from a development worker even with SES settings", () => {
        const settings = {
            ...baseEnvironment,
            CONVERSATION_EMAIL_UPDATE_EMAIL_FROM_ADDRESS: "updates@example.org",
            CONVERSATION_EMAIL_UPDATE_SES_CONFIGURATION_SET: "updates",
        };
        expect(() => parseConversationEmailWorkerEnvironment(settings)).toThrow(
            /SES delivery/,
        );
        expect(() =>
            parseConversationEmailWorkerEnvironment({
                ...settings,
                NODE_ENV: "production",
                AGORA_DEV_MODE: "false",
            }),
        ).not.toThrow();
    });

    it.each([
        "http://localhost:5173",
        "http://localhost:3200",
        "http://127.0.0.1:53217",
    ])("allows %s only for simulated delivery", (site) => {
        const environment = {
            ...baseEnvironment,
            CONVERSATION_EMAIL_UPDATE_SITE_BASE_URL: site,
        };
        expect(() =>
            parseConversationEmailWorkerEnvironment({
                ...environment,
                CONVERSATION_EMAIL_UPDATE_PROVIDER: "simulated",
                CONVERSATION_EMAIL_UPDATE_SIMULATOR_ENABLED: "true",
            }),
        ).not.toThrow();
        expect(() =>
            parseConversationEmailWorkerEnvironment({
                ...environment,
                CONVERSATION_EMAIL_UPDATE_PROVIDER: "ses",
                CONVERSATION_EMAIL_UPDATE_EMAIL_FROM_ADDRESS:
                    "updates@example.com",
                CONVERSATION_EMAIL_UPDATE_SES_CONFIGURATION_SET: "updates",
            }),
        ).toThrow(/HTTPS/);
    });

    it("rejects remote HTTP links even for the simulator", () => {
        expect(() =>
            parseConversationEmailWorkerEnvironment({
                ...baseEnvironment,
                CONVERSATION_EMAIL_UPDATE_PROVIDER: "simulated",
                CONVERSATION_EMAIL_UPDATE_SIMULATOR_ENABLED: "true",
                CONVERSATION_EMAIL_UPDATE_SITE_BASE_URL: "http://example.com",
            }),
        ).toThrow(/HTTPS/);
    });

    it("accepts an explicitly enabled development simulator", () => {
        expect(
            parseConversationEmailWorkerEnvironment({
                ...baseEnvironment,
                CONVERSATION_EMAIL_UPDATE_PROVIDER: "simulated",
                CONVERSATION_EMAIL_UPDATE_SIMULATOR_ENABLED: "true",
            }).CONVERSATION_EMAIL_UPDATE_PROVIDER,
        ).toBe("simulated");
    });

    it.each(["staging", "production", "test"])(
        "rejects the simulator in %s",
        (NODE_ENV) => {
            expect(() =>
                parseConversationEmailWorkerEnvironment({
                    ...baseEnvironment,
                    NODE_ENV,
                    CONVERSATION_EMAIL_UPDATE_PROVIDER: "simulated",
                    CONVERSATION_EMAIL_UPDATE_SIMULATOR_ENABLED: "true",
                }),
            ).toThrow();
        },
    );

    it("rejects simulation without both explicit safety switches", () => {
        expect(() =>
            parseConversationEmailWorkerEnvironment({
                ...baseEnvironment,
                AGORA_DEV_MODE: "false",
                CONVERSATION_EMAIL_UPDATE_PROVIDER: "simulated",
                CONVERSATION_EMAIL_UPDATE_SIMULATOR_ENABLED: "true",
            }),
        ).toThrow();
        expect(() =>
            parseConversationEmailWorkerEnvironment({
                ...baseEnvironment,
                CONVERSATION_EMAIL_UPDATE_PROVIDER: "simulated",
                CONVERSATION_EMAIL_UPDATE_SIMULATOR_ENABLED: "false",
            }),
        ).toThrow();
    });

    it("rejects simultaneous simulated and SES configuration", () => {
        expect(() =>
            parseConversationEmailWorkerEnvironment({
                ...baseEnvironment,
                CONVERSATION_EMAIL_UPDATE_PROVIDER: "simulated",
                CONVERSATION_EMAIL_UPDATE_SIMULATOR_ENABLED: "true",
                CONVERSATION_EMAIL_UPDATE_EMAIL_FROM_ADDRESS:
                    "updates@example.com",
            }),
        ).toThrow();
    });
});

describe("Conversation Email Updates observability configuration", () => {
    it("uses low-frequency reconciliation when notifications are quiet", () => {
        expect(
            parseConversationEmailWorkerEnvironment({})
                .CONVERSATION_EMAIL_UPDATE_WORKER_POLL_INTERVAL_MS,
        ).toBe(30_000);
    });

    it("bounds the heartbeat interval", () => {
        expect(
            parseConversationEmailWorkerEnvironment({
                CONVERSATION_EMAIL_UPDATE_WORKER_HEARTBEAT_INTERVAL_MS: "60000",
            }).CONVERSATION_EMAIL_UPDATE_WORKER_HEARTBEAT_INTERVAL_MS,
        ).toBe(60_000);
        expect(() =>
            parseConversationEmailWorkerEnvironment({
                CONVERSATION_EMAIL_UPDATE_WORKER_HEARTBEAT_INTERVAL_MS: "59999",
            }),
        ).toThrow();
        expect(() =>
            parseConversationEmailWorkerEnvironment({
                CONVERSATION_EMAIL_UPDATE_WORKER_HEARTBEAT_INTERVAL_MS:
                    "3600001",
            }),
        ).toThrow();
    });

    it("rejects worker identifiers that could contain contact data", () => {
        expect(() =>
            parseConversationEmailWorkerEnvironment({
                CONVERSATION_EMAIL_UPDATE_WORKER_ID: "operator@example.com",
            }),
        ).toThrow();
    });
});
