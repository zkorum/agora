import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Dto } from "@/shared/types/dto.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";
import { nowZeroMs } from "@/shared/util.js";
import type { ValkeyRef } from "@/service/valkeyRef.js";
import type { GoogleCloudCredentials } from "@/shared-backend/googleCloudAuth.js";
import type { z } from "zod";
import { createComparisonStatement } from "@/service/comparisonStatements.js";
import { isActiveRegisteredDeviceStatus } from "@/service/authUtil.js";
import {
    listManagedComparisonItems,
    moderateRankingItem,
    readRankingItemModerationHistory,
} from "@/service/rankingItemModeration.js";

interface PrioritizationItemOptions {
    db: PostgresJsDatabase;
    auth: Pick<
        RequestAuthentication,
        | "requireAuthenticatedUserId"
        | "requireRegisteredDevice"
        | "getOptionalDeviceStatus"
        | "verifyUcan"
    >;
    queueValkeyRef: ValkeyRef;
    googleCloudCredentials: GoogleCloudCredentials | undefined;
}

export const prioritizationItemRoutes: FastifyPluginCallbackZod<
    PrioritizationItemOptions
> = (api, { db, auth, queueValkeyRef, googleCloudCredentials }, done) => {
    api.post(
        "/conversation/management/comparisons/moderation/list",
        {
            schema: {
                body: Dto.managedComparisonItemsRequest,
                response: { 200: Dto.managedComparisonItems },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await listManagedComparisonItems({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            });
        },
    );
    api.post(
        "/conversation/management/comparisons/moderation/change",
        {
            schema: {
                body: Dto.moderateManagedComparisonItemRequest,
                response: { 200: Dto.gatheringSuccessResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            await moderateRankingItem({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
                valkey: queueValkeyRef.current,
                method: "comparisons",
                scopeMode: "project",
            });
            return { success: true } satisfies z.output<
                typeof Dto.gatheringSuccessResponse
            >;
        },
    );

    const methods: ("comparisons" | "qv")[] = ["comparisons", "qv"];
    for (const method of methods) {
        api.route({
            method: "POST",
            url: `/prioritization/${method}/statements/moderate`,
            schema: { body: Dto.moderateRankingItemRequest },
            handler: async (request, reply) => {
                const { deviceStatus } =
                    await auth.requireRegisteredDevice(request);
                await moderateRankingItem({
                    method,
                    db,
                    userId: deviceStatus.userId,
                    request: request.body,
                    valkey: queueValkeyRef.current,
                });
                return reply.send();
            },
        });
        api.route({
            method: "POST",
            url: `/prioritization/${method}/statements/moderation-history`,
            schema: {
                body: Dto.rankingItemModerationHistoryRequest,
                response: { 200: Dto.rankingItemModerationHistoryResponse },
            },
            handler: async (request, reply) => {
                reply.header("Cache-Control", "private, no-store");
                const deviceStatus =
                    await auth.getOptionalDeviceStatus(request);
                return await readRankingItemModerationHistory({
                    method,
                    db,
                    userId:
                        deviceStatus.isKnown &&
                        isActiveRegisteredDeviceStatus(deviceStatus)
                            ? deviceStatus.userId
                            : undefined,
                    request: request.body,
                });
            },
        });
    }
    api.route({
        method: "POST",
        url: "/prioritization/comparisons/statements/create",
        schema: {
            body: Dto.createComparisonStatementRequest,
            response: { 200: Dto.createComparisonStatementResponse },
        },
        handler: async (request) => {
            const { didWrite } = await auth.verifyUcan(request);
            return await createComparisonStatement({
                db,
                request: request.body,
                didWrite,
                userAgent: request.headers["user-agent"] ?? "Unknown device",
                now: nowZeroMs(),
                currentDisplayLanguage: getRequestDisplayLanguage(request),
                googleCloudCredentials,
                valkey: queueValkeyRef.current,
            });
        },
    });

    done();
};
