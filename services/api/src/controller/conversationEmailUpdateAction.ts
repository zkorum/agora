import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import {
    createConversationEmailUpdateActionConcurrencyGuard,
    hashConversationEmailUpdateActionToken,
    type ConversationEmailUpdateActionService,
} from "@/service/conversationEmailUpdateAction.js";
import { Dto } from "@/shared/types/dto.js";

function readActionToken(value: unknown): string | undefined {
    if (typeof value !== "object" || value === null || !("token" in value)) {
        return undefined;
    }
    return typeof value.token === "string" ? value.token : undefined;
}

function actionRateLimitKey(request: FastifyRequest): string {
    const token =
        readActionToken(request.body) ?? readActionToken(request.params);
    return token === undefined
        ? "invalid-capability"
        : `capability:${hashConversationEmailUpdateActionToken(token)}`;
}

async function hasValidOneClickBody(request: FastifyRequest): Promise<boolean> {
    if (!request.isMultipart()) {
        const contentType = request.headers["content-type"]
            ?.split(";", 1)
            .at(0)
            ?.trim()
            .toLowerCase();
        return (
            contentType === "application/x-www-form-urlencoded" &&
            Dto.conversationEmailUpdateActionOneClickBody.safeParse(
                request.body,
            ).success
        );
    }

    let foundExactField = false;
    const parts = request.parts({
        limits: {
            fieldNameSize: 64,
            fieldSize: 32,
            fields: 1,
            files: 0,
            parts: 1,
        },
    });
    for await (const part of parts) {
        if (
            part.type !== "field" ||
            foundExactField ||
            part.fieldname !== "List-Unsubscribe" ||
            part.value !== "One-Click" ||
            part.fieldnameTruncated ||
            part.valueTruncated
        ) {
            return false;
        }
        foundExactField = true;
    }
    return foundExactField;
}

interface ConversationEmailUpdateActionOptions {
    service: ConversationEmailUpdateActionService;
}

export const conversationEmailUpdateActionRoutes: FastifyPluginCallbackZod<
    ConversationEmailUpdateActionOptions
> = (api, { service }, done) => {
    api.addContentTypeParser(
        "application/x-www-form-urlencoded",
        { parseAs: "string" },
        (_request, body, next) => {
            next(null, body);
        },
    );
    api.addHook("onRequest", (_request, reply, next) => {
        reply.headers({
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
            "X-Robots-Tag": "noindex, nofollow",
            "Content-Security-Policy":
                "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
        });
        next();
    });
    const resolveRateLimit = api.rateLimit({
        max: 30,
        timeWindow: 60_000,
        keyGenerator: actionRateLimitKey,
    });
    const mutationRateLimit = api.rateLimit({
        max: 10,
        timeWindow: 60_000,
        keyGenerator: actionRateLimitKey,
    });
    const concurrencyGuard =
        createConversationEmailUpdateActionConcurrencyGuard({
            maximumConcurrent: 64,
        });

    async function runAction<T>(operation: () => Promise<T>): Promise<T> {
        const result = await concurrencyGuard.run(operation);
        if (result === undefined) {
            throw api.httpErrors.serviceUnavailable(
                "Recipient action service is busy",
            );
        }
        return result;
    }

    api.route({
        method: "POST",
        url: "/resolve",
        preHandler: resolveRateLimit,
        schema: {
            security: [],
            body: Dto.conversationEmailUpdateActionResolveRequest,
            response: {
                200: Dto.conversationEmailUpdateActionResolveResponse,
            },
        },
        handler: async (request) =>
            await runAction(() => service.resolve(request.body)),
    });
    api.route({
        method: "POST",
        url: "/unsubscribe",
        preHandler: mutationRateLimit,
        schema: {
            security: [],
            body: Dto.conversationEmailUpdateActionUnsubscribeRequest,
            response: {
                200: Dto.conversationEmailUpdateActionUnsubscribeResponse,
            },
        },
        handler: async (request) =>
            await runAction(() => service.unsubscribe(request.body)),
    });
    api.route({
        method: "POST",
        url: "/manage/opt-out",
        preHandler: mutationRateLimit,
        schema: {
            security: [],
            body: Dto.conversationEmailUpdateActionManageOptOutRequest,
            response: {
                200: Dto.conversationEmailUpdateActionManageOptOutResponse,
            },
        },
        handler: async (request) =>
            await runAction(() => service.manageOptOut(request.body)),
    });
    api.route({
        method: "POST",
        url: "/report",
        preHandler: mutationRateLimit,
        schema: {
            security: [],
            body: Dto.conversationEmailUpdateActionReportRequest,
            response: {
                200: Dto.conversationEmailUpdateActionReportResponse,
            },
        },
        handler: async (request) =>
            await runAction(() => service.submitReport(request.body)),
    });
    api.route({
        method: "POST",
        url: "/one-click/:token",
        logLevel: "silent",
        preHandler: mutationRateLimit,
        schema: {
            security: [],
            params: Dto.conversationEmailUpdateActionOneClickParams,
            response: {
                200: Dto.conversationEmailUpdateActionOneClickResponse,
            },
        },
        handler: async (request) => {
            if (!(await hasValidOneClickBody(request))) {
                throw api.httpErrors.badRequest(
                    "Invalid one-click unsubscribe body",
                );
            }
            return await runAction(() =>
                service.unsubscribe({ token: request.params.token }),
            );
        },
    });
    done();
};
