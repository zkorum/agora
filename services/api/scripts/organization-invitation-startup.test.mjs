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

function start(overrides) {
    return spawnSync(process.execPath, ["--import", "tsx", "src/app.ts"], {
        cwd: new URL("../", import.meta.url),
        encoding: "utf8",
        timeout: 10_000,
        env: {
            NODE_ENV: "production",
            DOTENV_CONFIG_PATH: "/dev/null",
            CORS_ORIGIN_LIST: "https://agora.example.org",
            PEPPERS: "synthetic-test-pepper",
            VERIFICATOR_SVC_BASE_URL: "https://verificator.example.org",
            PHONE_AUTH_MODE: "disabled",
            GATHERING_TO_POLIS_ENABLED: "false",
            ORGANIZATION_INVITATION_FRONTEND_ORIGIN:
                "https://agora.example.org",
            ...overrides,
        },
    });
}

test("production startup requires real organization invitation delivery", () => {
    for (const overrides of [
        {},
        { ORGANIZATION_INVITATION_EMAIL_MODE: "disabled" },
    ]) {
        const disabled = start(overrides);
        assert.equal(disabled.status, 1, disabled.stderr);
        assert.match(
            disabled.stderr,
            /Production requires ORGANIZATION_INVITATION_EMAIL_MODE=ses/,
        );
    }
    const mock = start({ ORGANIZATION_INVITATION_EMAIL_MODE: "mock" });
    assert.equal(mock.status, 1, mock.stderr);
    assert.match(
        mock.stderr,
        /Mock organization invitation delivery requires development or staging/,
    );
});

test("production startup identifies missing or mismatched invitation SES configuration", () => {
    const missing = start({ ORGANIZATION_INVITATION_EMAIL_MODE: "ses" });
    assert.equal(missing.status, 1, missing.stderr);
    for (const setting of Object.keys(ses)) {
        if (setting !== "ORGANIZATION_INVITATION_EMAIL_MODE")
            assert.match(missing.stderr, new RegExp(setting));
    }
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
    for (const NODE_ENV of ["development", "staging"]) {
        const result = start({
            NODE_ENV,
            ORGANIZATION_INVITATION_EMAIL_MODE: "mock",
        });
        assert.equal(result.status, 0, result.stderr);
    }
});
