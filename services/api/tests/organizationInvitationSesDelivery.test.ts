import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createOrganizationInvitationSesSender } from "../src/service/organizationInvitationSesDelivery.js";

it("requires the invitation role even when the EC2 host shares its account", async () => {
    // Exercise the real SDK's profile, credential renewal and signer against local endpoints.
    const account = "012345678901";
    let role: "initial" | "denied" | "wrong-account" | "renewed" = "initial";
    const senders: string[] = [];
    const server = createServer((request, response) => {
        request.resume();
        const expiry = new Date(Date.now() + 3_600_000).toISOString();
        if (request.url === "/latest/api/token") {
            response.end("local-token");
            return;
        }
        const metadata = "/latest/meta-data/iam/security-credentials/";
        if (request.url === metadata) {
            response.end("host");
            return;
        }
        if (request.url === `${metadata}host`) {
            response.end(
                JSON.stringify({
                    AccountId: account,
                    AccessKeyId: "host",
                    SecretAccessKey: "test",
                    Token: "test",
                    Expiration: expiry,
                }),
            );
            return;
        }
        if (request.url === "/v2/email/outbound-emails") {
            const signer =
                request.headers.authorization?.match(/Credential=([^/]+)/);
            senders.push(signer?.[1] ?? "unsigned");
            response.end(JSON.stringify({ MessageId: randomUUID() }));
            return;
        }
        response.setHeader("Content-Type", "text/xml");
        if (role === "denied") {
            response.writeHead(403);
            response.end(
                "<ErrorResponse><Error><Code>AccessDenied</Code></Error></ErrorResponse>",
            );
            return;
        }
        const id = role === "wrong-account" ? "999999999999" : account;
        response.end(`<AssumeRoleResponse><AssumeRoleResult>
            <Credentials><AccessKeyId>${role}</AccessKeyId>
            <SecretAccessKey>test</SecretAccessKey><SessionToken>test</SessionToken>
            <Expiration>${expiry}</Expiration></Credentials>
            <AssumedRoleUser><Arn>arn:aws:sts::${id}:assumed-role/invitations/test</Arn></AssumedRoleUser>
            </AssumeRoleResult></AssumeRoleResponse>`);
    });
    const directory = await mkdtemp(join(tmpdir(), "invitation-aws-"));
    try {
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        const address = server.address();
        if (!address || typeof address === "string")
            throw new Error("Missing test server address");
        const endpoint = `http://127.0.0.1:${address.port}`;
        const config = join(directory, "config");
        await writeFile(
            config,
            `[profile invitations]
role_arn = arn:aws:iam::${account}:role/invitations
credential_source = Ec2InstanceMetadata
`,
        );
        for (const key of Object.keys(process.env)) {
            if (key.startsWith("AWS_")) vi.stubEnv(key, undefined);
        }
        vi.stubEnv("AWS_PROFILE", "invitations");
        vi.stubEnv("AWS_CONFIG_FILE", join(directory, "missing"));
        vi.stubEnv("AWS_SHARED_CREDENTIALS_FILE", join(directory, "empty"));
        vi.stubEnv("AWS_EC2_METADATA_DISABLED", "true");
        vi.stubEnv("AWS_EC2_METADATA_SERVICE_ENDPOINT", endpoint);
        vi.stubEnv("AWS_ENDPOINT_URL", endpoint);
        vi.useFakeTimers({ toFake: ["Date"] });
        const settings = {
            ORGANIZATION_INVITATION_FRONTEND_ORIGIN: "https://example.org",
            ORGANIZATION_INVITATION_SES_REGION: "eu-west-1",
            ORGANIZATION_INVITATION_SES_ACCOUNT_ID: account,
            ORGANIZATION_INVITATION_SES_FROM_ADDRESS: "invite@example.org",
            ORGANIZATION_INVITATION_SES_CONFIGURATION_SET: "invitations",
            ORGANIZATION_INVITATION_SNS_TOPIC_ARN: `arn:aws:sns:eu-west-1:${account}:invitations`,
            ORGANIZATION_INVITATION_SUPPRESSION_KEY: "aa".repeat(32),
        };
        const message = {
            attemptId: randomUUID(),
            to: "recipient@example.invalid",
            subject: "Invitation",
            text: "Test invitation",
        };
        const missingProfile = createOrganizationInvitationSesSender(settings);
        try {
            expect(await missingProfile.send(message)).toBe("provider_blocked");
        } finally {
            missingProfile.close();
        }

        vi.stubEnv("AWS_CONFIG_FILE", config);
        const sender = createOrganizationInvitationSesSender(settings);
        const send = () => sender.send(message);
        try {
            expect(await send()).toBe("accepted");
            // A valid session is reused without calling STS for every email.
            role = "denied";
            expect(await send()).toBe("accepted");
            // Inside the SDK's five-minute refresh window, before expiration.
            vi.advanceTimersByTime(56 * 60_000);
            expect(await send()).toBe("provider_blocked");
            role = "wrong-account";
            expect(await send()).toBe("provider_blocked");
            role = "renewed";
            expect(await send()).toBe("accepted");
            expect(senders).toEqual(["initial", "initial", "renewed"]);
        } finally {
            sender.close();
        }
    } finally {
        vi.useRealTimers();
        vi.unstubAllEnvs();
        server.close();
        server.closeAllConnections();
        await rm(directory, { recursive: true, force: true });
    }
});
