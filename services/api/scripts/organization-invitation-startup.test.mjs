import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const ses = {
    ORGANIZATION_INVITATION_EMAIL_MODE: "ses",
    ORGANIZATION_INVITATION_SES_REGION: "eu-west-1",
    ORGANIZATION_INVITATION_SES_ACCOUNT_ID: "012345678901",
    ORGANIZATION_INVITATION_SES_FROM_ADDRESS: "invites@invites.example.org",
    ORGANIZATION_INVITATION_SES_CONFIGURATION_SET: "organization-invitations",
    ORGANIZATION_INVITATION_SNS_TOPIC_ARN:
        "arn:aws:sns:eu-west-1:012345678901:organization-invitations",
    ORGANIZATION_INVITATION_SUPPRESSION_KEY: "a7".repeat(32),
};

function start(overrides, entry = ["src/app.ts"]) {
    return spawnSync(process.execPath, ["--import", "tsx", ...entry], {
        cwd: new URL("../", import.meta.url),
        encoding: "utf8",
        timeout: 10_000,
        env: {
            NODE_ENV: "production",
            DOTENV_CONFIG_PATH: "/dev/null",
            CORS_ORIGIN_LIST: "https://agora.example.org",
            VERIFICATOR_SVC_BASE_URL: "https://verificator.example.org",
            PHONE_AUTH_MODE: "disabled",
            GATHERING_TO_POLIS_ENABLED: "false",
            ...overrides,
        },
    });
}

test("only the production HTTP process requires authentication and signing settings", () => {
    const entry = [
        "--input-type=module",
        "-e",
        `import { server } from "./src/app.ts";
         import { configureHttp } from "./src/startup/http.ts";
         await configureHttp(server);
         await server.close();`,
    ];
    const http = {
        PEPPERS: "synthetic-test-pepper",
        ORGANIZATION_INVITATION_SES_ACCOUNT_ID:
            ses.ORGANIZATION_INVITATION_SES_ACCOUNT_ID,
        ORGANIZATION_INVITATION_SUPPRESSION_KEY:
            ses.ORGANIZATION_INVITATION_SUPPRESSION_KEY,
        ORGANIZATION_DELETION_SIGNING_KEY: "b8".repeat(32),
        TURNSTILE_ENABLED: "true",
        TURNSTILE_SECRET_KEY: "synthetic",
        TURNSTILE_ALLOWED_HOSTNAMES: "agora.example.org",
        QUEUE_VALKEY_URL: "valkey://localhost:6379",
    };
    const valid = start(http, entry);
    assert.equal(valid.status, 0, valid.stderr);
    for (const key of [
        "PEPPERS",
        "ORGANIZATION_DELETION_SIGNING_KEY",
        "QUEUE_VALKEY_URL",
    ]) {
        const result = start({ ...http, [key]: undefined }, entry);
        assert.equal(result.status, 1);
        assert.match(result.stderr, new RegExp(key));
    }
    const stagingImages = start(
        {
            ...http,
            IMAGES_SERVICE_BASE_URL: "https://staging.agoracitizen.app/images/",
        },
        entry,
    );
    assert.equal(stagingImages.status, 1);
    assert.match(stagingImages.stderr, /IMAGES_SERVICE_BASE_URL/);
    const reused = start({
        ...http,
        ORGANIZATION_DELETION_SIGNING_KEY:
            ses.ORGANIZATION_INVITATION_SUPPRESSION_KEY.toUpperCase(),
    });
    assert.equal(reused.status, 1);
    assert.match(reused.stderr, /independent signing and suppression keys/);
});

test("production startup requires real organization invitation delivery", () => {
    const defaults = start({
        ORGANIZATION_INVITATION_SES_ACCOUNT_ID:
            ses.ORGANIZATION_INVITATION_SES_ACCOUNT_ID,
        ORGANIZATION_INVITATION_SUPPRESSION_KEY:
            ses.ORGANIZATION_INVITATION_SUPPRESSION_KEY,
    });
    assert.equal(defaults.status, 0, defaults.stderr);
    const disabled = start({ ORGANIZATION_INVITATION_EMAIL_MODE: "disabled" });
    assert.equal(disabled.status, 1, disabled.stderr);
    assert.match(
        disabled.stderr,
        /Production requires ORGANIZATION_INVITATION_EMAIL_MODE=ses/,
    );
    const mock = start({ ORGANIZATION_INVITATION_EMAIL_MODE: "mock" });
    assert.equal(mock.status, 1, mock.stderr);
    assert.match(
        mock.stderr,
        /Mock organization invitation delivery requires development or staging/,
    );
});

test("production startup identifies missing or mismatched invitation SES configuration", () => {
    const missing = start({});
    assert.equal(missing.status, 1, missing.stderr);
    assert.match(missing.stderr, /ORGANIZATION_INVITATION_SUPPRESSION_KEY/);
    const missingAccount = start({
        ...ses,
        ORGANIZATION_INVITATION_SES_ACCOUNT_ID: undefined,
    });
    assert.equal(missingAccount.status, 1, missingAccount.stderr);
    assert.match(
        missingAccount.stderr,
        /ORGANIZATION_INVITATION_SES_ACCOUNT_ID/,
    );
    for (const overrides of [
        { ORGANIZATION_INVITATION_SES_ACCOUNT_ID: "112345678901" },
        { ORGANIZATION_INVITATION_SES_REGION: "us-east-1" },
    ]) {
        const mismatch = start({ ...ses, ...overrides });
        assert.equal(mismatch.status, 1, mismatch.stderr);
        assert.match(
            mismatch.stderr,
            /configured invitation SES account and region/,
        );
    }
});

test("invitations and Updates can share an account and region with separate feedback routing", () => {
    const sharedAccount = {
        ...ses,
        CONVERSATION_EMAIL_UPDATE_EXPECTED_SNS_TOPIC_ARN:
            "arn:aws:sns:eu-west-1:012345678901:conversation-updates-ses-events",
        CONVERSATION_EMAIL_UPDATE_SES_CONFIGURATION_SET: "conversation-updates",
    };
    const valid = start(sharedAccount);
    assert.equal(valid.status, 0, valid.stderr);

    const sharedTopic = start({
        ...sharedAccount,
        CONVERSATION_EMAIL_UPDATE_EXPECTED_SNS_TOPIC_ARN:
            ses.ORGANIZATION_INVITATION_SNS_TOPIC_ARN,
    });
    assert.equal(sharedTopic.status, 1, sharedTopic.stderr);
    assert.match(sharedTopic.stderr, /distinct SNS topics/);

    const sharedSet = start({
        ...sharedAccount,
        ORGANIZATION_INVITATION_SES_CONFIGURATION_SET: "conversation-updates",
    });
    assert.equal(sharedSet.status, 1, sharedSet.stderr);
    assert.match(sharedSet.stderr, /distinct SES configuration sets/);
});

test("configuration set names are local to the SES account and region", () => {
    const separateAccount = start({
        ...ses,
        CONVERSATION_EMAIL_UPDATE_EXPECTED_SNS_TOPIC_ARN:
            "arn:aws:sns:eu-west-1:112345678901:updates",
        CONVERSATION_EMAIL_UPDATE_SES_CONFIGURATION_SET:
            ses.ORGANIZATION_INVITATION_SES_CONFIGURATION_SET,
    });
    assert.equal(separateAccount.status, 0, separateAccount.stderr);
});

test("valid production SES configuration allows startup even during an invitation pause", () => {
    const result = start({
        ...ses,
        ORGANIZATION_INVITATION_EMAIL_KILL_SWITCH: "true",
    });
    assert.equal(result.status, 0, result.stderr);
});

test("capture remains opt-in in development and staging", () => {
    const missingOrigin = start({
        NODE_ENV: "development",
        ORGANIZATION_INVITATION_EMAIL_MODE: "mock",
    });
    assert.equal(missingOrigin.status, 1, missingOrigin.stderr);
    assert.match(missingOrigin.stderr, /trusted HTTPS frontend origin/);
    for (const NODE_ENV of ["development", "staging"]) {
        const result = start({
            NODE_ENV,
            ORGANIZATION_INVITATION_EMAIL_MODE: "mock",
            ORGANIZATION_INVITATION_FRONTEND_ORIGIN:
                "https://agora.example.org",
        });
        assert.equal(result.status, 0, result.stderr);
    }
});
