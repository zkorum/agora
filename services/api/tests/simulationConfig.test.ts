import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { configSchema } from "../src/app.js";
import { gatheringToPolisWorkerConfig } from "../src/gathering-to-polis-worker/config.js";
import { isWorkshopDestination } from "../src/localDelivery.js";

const instance = randomUUID();
const api = "http://127.0.0.1:8080";
const database = `postgres://postgres@127.0.0.1:52432/agora_sim_${instance.replaceAll("-", "")}`;
const workshop = {
    NODE_ENV: "development",
    AGORA_SIMULATION_ID: instance,
    AGORA_OTP_INBOX: "/private/inbox",
    PEPPERS: "synthetic-test-pepper",
    CONNECTION_STRING: database,
    CONNECTION_STRING_READ: database,
    QUEUE_VALKEY_URL: "valkey://127.0.0.1:51379",
    CORS_ORIGIN_LIST: "http://127.0.0.1:35173",
    SERVER_URL_DEV: api,
    VERIFICATOR_SVC_BASE_URL: api,
    REACHER_BASE_URL: "http://127.0.0.1:35353",
    AI_SUGGESTIONS_SOURCE: "simulated",
    GATHERING_TO_POLIS_PROVIDER: "simulated",
    EXPORT_CONVOS_ENABLED: "false",
};

describe("environment isolation", () => {
    it("defaults to local generation and no cloud storage without NODE_ENV", () => {
        const input = {
            CORS_ORIGIN_LIST: api,
            VERIFICATOR_SVC_BASE_URL: api,
            AI_SUGGESTIONS_ENABLED: "true",
        };
        expect(configSchema.parse(input)).toMatchObject({
            NODE_ENV: "development",
            AI_SUGGESTIONS_SOURCE: "simulated",
            GATHERING_TO_POLIS_PROVIDER: "simulated",
            EXPORT_CONVOS_ENABLED: false,
            managedMedia: undefined,
        });
        for (const override of [
            { AI_SUGGESTIONS_SOURCE: "bedrock" },
            { GATHERING_TO_POLIS_PROVIDER: "bedrock" },
            {
                EXPORT_CONVOS_AWS_S3_BUCKET_NAME:
                    "agora-prod-conversation-exports",
            },
            { PROJECT_DOCUMENTS_AWS_S3_BUCKET_NAME: "agora-prod-documents" },
        ])
            expect(
                configSchema.safeParse({ ...input, ...override }).success,
            ).toBe(false);
    });

    it("requires an explicit deployed environment for the Bedrock worker", () => {
        const input = { GATHERING_TO_POLIS_PROVIDER: "bedrock" };
        for (const NODE_ENV of [undefined, "development", "test"])
            expect(
                gatheringToPolisWorkerConfig.safeParse({ ...input, NODE_ENV })
                    .success,
            ).toBe(false);
        expect(
            gatheringToPolisWorkerConfig.parse({
                ...input,
                NODE_ENV: "production",
            }),
        ).toMatchObject({
            AI_SUGGESTIONS_BEDROCK_REGION: "us-east-1",
            GATHERING_TO_POLIS_CHECK_REGION: "eu-west-1",
        });
    });

    it("limits workshop OTPs to reserved destinations", () => {
        expect(isWorkshopDestination("fresh@example.org")).toBe(true);
        expect(isWorkshopDestination("+12025550199")).toBe(true);
        for (const destination of [
            "fresh@example.org.invalid",
            "fresh@otherexample.org",
            "+12025550200",
            "+120255501990",
        ])
            expect(isWorkshopDestination(destination)).toBe(false);
    });

    it("refuses workshop settings independently on ordinary staging", () => {
        const staging = {
            NODE_ENV: "staging",
            CORS_ORIGIN_LIST: "https://app.example.invalid",
            PEPPERS: workshop.PEPPERS,
            VERIFICATOR_SVC_BASE_URL: "https://verificator.example.invalid",
        };
        expect(configSchema.parse(staging)).toMatchObject({
            IMAGES_SERVICE_BASE_URL: "https://staging.agoracitizen.app/images/",
            managedMedia: undefined,
            GATHERING_TO_POLIS_ENABLED: false,
            ORGANIZATION_INVITATION_EMAIL_MODE: "disabled",
        });
        for (const override of [
            { GATHERING_TO_POLIS_ENABLED: "true" },
            { MODE: "test" },
            { AGORA_DEV_MODE: "true" },
            { MANAGED_MEDIA_MODE: "simulated" },
            { MANAGED_MEDIA_MODE: "s3" },
            { MANAGED_MEDIA_S3_BUCKET: "agora-prod-managed-media" },
            { AGORA_OTP_INBOX: "/private/inbox" },
            { SPECIALLY_AUTHORIZED_EMAILS: "fresh@example.org" },
            { SPECIALLY_AUTHORIZED_PHONES: "+12025550199" },
            { TEST_CODE: "123456" },
            { AI_SUGGESTIONS_SOURCE: "simulated" },
            { GATHERING_TO_POLIS_PROVIDER: "simulated" },
        ]) {
            expect(
                configSchema.safeParse({ ...staging, ...override }).success,
                Object.keys(override).join(","),
            ).toBe(false);
        }
    });

    it("keeps simulated image storage on the workshop provider", () => {
        expect(configSchema.parse(workshop).IMAGES_SERVICE_BASE_URL).toBe(
            `${api}/images/`,
        );
        const media = {
            ...workshop,
            MANAGED_MEDIA_MODE: "simulated",
            AWS_ENDPOINT_URL_S3: workshop.REACHER_BASE_URL,
        };
        expect(configSchema.parse(media).managedMedia).toMatchObject({
            mode: "simulated",
            endpoint: workshop.REACHER_BASE_URL,
        });
        for (const override of [
            { MANAGED_MEDIA_S3_BUCKET: "other-bucket" },
            { AWS_ENDPOINT_URL_S3: undefined },
            { AWS_ENDPOINT_URL_S3: "https://remote.invalid" },
        ]) {
            expect(
                configSchema.safeParse({ ...media, ...override }).success,
            ).toBe(false);
        }
    });

    it("accepts only local services and the run's dedicated database", () => {
        expect(configSchema.safeParse(workshop).success).toBe(true);
        for (const override of [
            { NODE_ENV: "staging" },
            { AGORA_SIMULATION_ID: randomUUID() },
            { CONNECTION_STRING_READ: `${database}?host=remote.invalid` },
            {
                CONNECTION_STRING: `${database}?host=remote.invalid`,
                CONNECTION_STRING_READ: `${database}?host=remote.invalid`,
            },
            { QUEUE_VALKEY_URL: "valkey://remote.invalid:6379" },
            { REACHER_BASE_URL: "http://127.0.0.1:8080@remote.invalid" },
            { CORS_ORIGIN_LIST: `${api},https://remote.invalid` },
            { AI_SUGGESTIONS_SOURCE: "bedrock" },
            { GATHERING_TO_POLIS_PROVIDER: "bedrock" },
            { GOOGLE_APPLICATION_CREDENTIALS: "credentials.json" },
            { MANAGED_MEDIA_S3_BUCKET: "other-bucket" },
            { SPECIALLY_AUTHORIZED_EMAILS: "owner@example.org" },
            { AGORA_OTP_INBOX: undefined },
        ]) {
            expect(
                configSchema.safeParse({ ...workshop, ...override }).success,
                Object.keys(override).join(","),
            ).toBe(false);
        }
    });
});
