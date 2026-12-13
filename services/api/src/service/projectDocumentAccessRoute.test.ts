import fastifyRateLimit from "@fastify/rate-limit";
import fastifySensible from "@fastify/sensible";
import Fastify, { type FastifyInstance } from "fastify";
import {
    serializerCompiler,
    validatorCompiler,
} from "fastify-type-provider-zod";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccessProjectDocumentRequest } from "@/shared/types/dto.js";
import {
    projectDocumentAccessRoutes,
    type ProjectDocumentAccessOptions,
} from "@/controller/projectDocumentAccess.js";

const USER_ID = "00000000-0000-4000-8000-000000000001";
const DOCUMENT_ID = "00000000-0000-4000-8000-000000000101";

function request(
    audience: AccessProjectDocumentRequest["audience"],
): AccessProjectDocumentRequest {
    return {
        projectSlug: "test-project",
        documentId: DOCUMENT_ID,
        audience,
        languageCode: "en",
        mode: "inline",
    };
}

describe("project document access route", () => {
    let server: FastifyInstance;
    let access: ProjectDocumentAccessOptions["access"];
    let requireAuthenticatedUserId: ProjectDocumentAccessOptions["auth"]["requireAuthenticatedUserId"];

    beforeEach(async () => {
        server = Fastify({ logger: false });
        await server.register(fastifySensible);
        await server.register(fastifyRateLimit, {
            global: false,
            hook: "preHandler",
        });
        server.setValidatorCompiler(validatorCompiler);
        server.setSerializerCompiler(serializerCompiler);

        access = vi.fn<ProjectDocumentAccessOptions["access"]>(
            ({ request: accessRequest }) =>
                Promise.resolve({
                    url: "https://documents.example.com/report.html",
                    expiresAt: new Date("2099-01-01"),
                    downloadFileName: "report.html",
                    contentType: "text/html",
                    audience: accessRequest.audience,
                    htmlScriptsEnabled: true,
                }),
        );
        requireAuthenticatedUserId = vi.fn<
            ProjectDocumentAccessOptions["auth"]["requireAuthenticatedUserId"]
        >((request) => {
            if (request.headers.authorization !== "Bearer valid") {
                throw server.httpErrors.unauthorized();
            }
            return Promise.resolve(USER_ID);
        });
        server.register(projectDocumentAccessRoutes, {
            prefix: "/api/v1/project/document",
            access,
            auth: { requireAuthenticatedUserId },
        });
        await server.ready();
    });

    afterEach(async () => {
        await server.close();
    });

    it("serves participant versions anonymously without authenticating", async () => {
        const response = await server.inject({
            method: "POST",
            url: "/api/v1/project/document/access",
            payload: request("participant"),
        });

        expect(response.statusCode).toBe(200);
        expect(response.headers["cache-control"]).toBe("no-store");
        expect(requireAuthenticatedUserId).not.toHaveBeenCalled();
        expect(access).toHaveBeenCalledExactlyOnceWith({
            request: request("participant"),
            authorization: { type: "public" },
            acceptedEncodings: ["gzip", "identity"],
        });
    });

    it("requires authentication for facilitator versions", async () => {
        const anonymousResponse = await server.inject({
            method: "POST",
            url: "/api/v1/project/document/access",
            payload: request("owner"),
        });
        expect(anonymousResponse.statusCode).toBe(401);
        expect(access).not.toHaveBeenCalled();

        const authenticatedResponse = await server.inject({
            method: "POST",
            url: "/api/v1/project/document/access",
            headers: { authorization: "Bearer valid" },
            payload: request("owner"),
        });
        expect(authenticatedResponse.statusCode).toBe(200);
        expect(authenticatedResponse.headers["cache-control"]).toBe("no-store");
        expect(access).toHaveBeenCalledExactlyOnceWith({
            request: request("owner"),
            authorization: { type: "facilitator", userId: USER_ID },
            acceptedEncodings: ["gzip", "identity"],
        });
    });

    it("rate limits facilitator access by requester", async () => {
        for (let requestCount = 0; requestCount < 60; requestCount += 1) {
            const response = await server.inject({
                method: "POST",
                url: "/api/v1/project/document/access",
                payload: request("owner"),
                headers: { authorization: "Bearer valid" },
            });
            expect(response.statusCode).toBe(200);
        }
        const blocked = await server.inject({
            method: "POST",
            url: "/api/v1/project/document/access",
            payload: request("owner"),
            headers: { authorization: "Bearer valid" },
        });

        expect(blocked.statusCode).toBe(429);
        expect(access).toHaveBeenCalledTimes(60);
    });

    it("permits a crowd behind the same IP without returning 429 or authenticating participant files", async () => {
        const responses = await Promise.all(
            Array.from(
                { length: 200 },
                async () =>
                    await server.inject({
                        method: "POST",
                        url: "/api/v1/project/document/access",
                        headers: { "accept-encoding": "gzip, br" },
                        payload: request("participant"),
                    }),
            ),
        );
        expect(responses.every((response) => response.statusCode === 200)).toBe(
            true,
        );
        expect(access).toHaveBeenCalledTimes(200);
        expect(requireAuthenticatedUserId).not.toHaveBeenCalled();
        expect(access).toHaveBeenLastCalledWith({
            request: request("participant"),
            authorization: { type: "public" },
            acceptedEncodings: ["br", "gzip", "identity"],
        });
    });
});
