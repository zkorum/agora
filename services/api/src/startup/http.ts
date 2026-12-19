import { withActorContext } from "@/service/expectedActor.js";
import fastifyCors from "@fastify/cors";
import fastifyMultipart from "@fastify/multipart";
import fastifyRateLimit from "@fastify/rate-limit";
import fastifySensible from "@fastify/sensible";
import fastifySSE from "@fastify/sse";
import fastifySwagger from "@fastify/swagger";
import type { FastifyError, FastifyInstance } from "fastify";
import {
    jsonSchemaTransform,
    serializerCompiler,
    validatorCompiler,
} from "fastify-type-provider-zod";
import { config } from "@/app.js";
import { MAX_CSV_FILE_SIZE } from "@/shared-app-api/csvUpload.js";
import { MAX_PROJECT_DOCUMENT_FILE_SIZE } from "@/shared/projectDocument.js";
import { getGovernanceConstraint } from "@/service/organizationIntegrity.js";
import { UcanReplayStoreUnavailable } from "@/service/ucanReplayGuard.js";
import { ParticipantRestricted } from "@/service/participationRestriction.js";

export async function configureHttp(server: FastifyInstance) {
    // The invitation sender also loads app.ts, but needs no HTTP credentials.
    const peppers = config.PEPPERS;
    if (!peppers) throw new Error("API requires PEPPERS");
    if (config.NODE_ENV === "production") {
        if (!config.ORGANIZATION_DELETION_SIGNING_KEY)
            throw new Error(
                "Production API requires ORGANIZATION_DELETION_SIGNING_KEY",
            );
        if (!config.QUEUE_VALKEY_URL)
            throw new Error("Production API requires QUEUE_VALKEY_URL");
        if (!config.TURNSTILE_ENABLED)
            throw new Error("Production API requires Turnstile");
    }
    if (config.AGORA_SIMULATION_ID) {
        const instance = config.AGORA_SIMULATION_ID;
        server.addHook("onRequest", async (request, reply) => {
            if (request.url === "/api/v1/auth/session")
                reply.header("X-Agora-Simulation", instance);
        });
    }
    server.addHook("onRequest", (_request, _reply, next) => {
        withActorContext(next);
    });
    server.register(fastifySensible);
    server.register(fastifyRateLimit, {
        global: false,
        hook: "preHandler",
    });
    server.register(fastifyCors, {
        exposedHeaders: ["Retry-After"],
        origin: (origin, cb) => {
            if (
                config.NODE_ENV === "development" &&
                !config.AGORA_SIMULATION_ID
            ) {
                cb(null, true);
                return;
            }
            if (origin === undefined) {
                // Same-origin request: browser omits Origin header for same-origin GET/HEAD.
                // Allow through — no CORS headers needed for same-origin.
                cb(null, true);
                return;
            }
            if (config.CORS_ORIGIN_LIST.includes(origin)) {
                cb(null, true);
                return;
            }
            cb(new Error("Not allowed"), false);
        },
    });

    // Register multipart once for CSV imports and project documents.
    server.register(fastifyMultipart, {
        limits: {
            fileSize: Math.max(
                MAX_CSV_FILE_SIZE,
                MAX_PROJECT_DOCUMENT_FILE_SIZE,
            ),
            files: 3,
        },
    });

    // The CommonJS package exposes the typed plugin on its default property.
    await server.register(fastifySSE.default);

    // Add schema validator and serializer
    server.setValidatorCompiler(validatorCompiler);
    server.setSerializerCompiler(serializerCompiler);
    await server.register(fastifySwagger, {
        openapi: {
            info: {
                title: "Agora Citizen Network",
                description: "Agora API",
                version: "1.0.0",
            },
            servers: [],
            security: [
                {
                    BearerAuth: [],
                },
            ],
            components: {
                securitySchemes: {
                    BearerAuth: {
                        type: "http",
                        scheme: "bearer",
                    },
                },
            },
        },
        transform: jsonSchemaTransform,
    });

    // Custom error handler
    server.setErrorHandler((error: FastifyError, _request, reply) => {
        if (error instanceof ParticipantRestricted) {
            reply
                .code(403)
                .send({
                    code: "participant_restricted",
                    restriction: error.restriction,
                });
            return;
        }
        if (error instanceof UcanReplayStoreUnavailable) {
            reply.send(server.httpErrors.serviceUnavailable());
            return;
        }
        const governanceConstraint = getGovernanceConstraint(error);
        if (governanceConstraint !== undefined) {
            reply.send(server.httpErrors.conflict(governanceConstraint));
            return;
        }

        // Do not expose provider failures, credentials or authorization details.
        const status = error.statusCode ?? 500;
        const { httpErrors } = server;
        const projected =
            status === 502
                ? httpErrors.badGateway()
                : status === 503
                  ? httpErrors.serviceUnavailable()
                  : status === 504
                    ? httpErrors.gatewayTimeout()
                    : status >= 500
                      ? httpErrors.internalServerError()
                      : status === 401
                        ? httpErrors.unauthorized()
                        : status === 403
                          ? httpErrors.forbidden()
                          : undefined;
        if (projected) projected.cause = error;
        reply.send(projected ?? error);
    });
    return { peppers };
}
