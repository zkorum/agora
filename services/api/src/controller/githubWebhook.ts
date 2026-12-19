import { Transform } from "node:stream";
import { httpErrors } from "@fastify/sensible";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import {
    handleIssueWebhook,
    parseWebhookPayload,
    verifyWebhookSignature,
} from "@/service/externalSource/github.js";
import type { ValkeyRef } from "@/service/valkeyRef.js";

interface GitHubWebhookOptions {
    db: PostgresJsDatabase;
    queueValkeyRef: ValkeyRef;
    secret: string | undefined;
}

export const githubWebhookRoutes: FastifyPluginCallbackZod<
    GitHubWebhookOptions
> = (api, { db, queueValkeyRef, secret }, done) => {
    const rawRequestBodies = new WeakMap<FastifyRequest, Buffer>();

    api.post(
        "/webhook/github",
        {
            config: {
                rateLimit: {
                    max: 60,
                    timeWindow: 60_000,
                    groupId: "comparison-github-webhook",
                },
            },
            preParsing(request, _reply, payload, next) {
                // Signatures cover the original bytes, before Fastify parses JSON.
                const chunks: Buffer[] = [];
                const capture = Object.assign(
                    new Transform({
                        transform(chunk: Buffer, _encoding, callback) {
                            chunks.push(chunk);
                            capture.receivedEncodedLength += chunk.length;
                            callback(null, chunk);
                        },
                        flush(callback) {
                            rawRequestBodies.set(
                                request,
                                Buffer.concat(chunks),
                            );
                            callback();
                        },
                    }),
                    { receivedEncodedLength: 0 },
                );
                next(null, payload.pipe(capture));
            },
        },
        async (request) => {
            if (secret === undefined) {
                throw httpErrors.serviceUnavailable(
                    "GitHub webhook secret not configured",
                );
            }
            const signature = request.headers["x-hub-signature-256"];
            if (typeof signature !== "string") {
                throw httpErrors.unauthorized(
                    "Missing X-Hub-Signature-256 header",
                );
            }

            const payload = rawRequestBodies.get(request);
            if (payload === undefined) {
                throw httpErrors.badRequest("Missing raw webhook body");
            }
            if (!verifyWebhookSignature({ payload, signature, secret })) {
                throw httpErrors.unauthorized("Invalid signature");
            }

            if (request.headers["x-github-event"] === "issues") {
                const issue = parseWebhookPayload({ rawPayload: request.body });
                if (issue)
                    await handleIssueWebhook({
                        db,
                        payload: issue,
                        valkey: queueValkeyRef.current,
                    });
            }
            return { ok: true };
        },
    );
    done();
};
