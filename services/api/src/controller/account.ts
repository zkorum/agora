import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import {
    changeSettingsUsername,
    checkUserNameInUse,
    deleteUserAccount,
    generateUnusedRandomUsername,
    readAccountDeletionOutcome,
    submitUsernameChange,
} from "@/service/account.js";
import { readAccountDeletionBlockers } from "@/service/accountOrganizationLifecycle.js";
import { getGovernanceConstraint } from "@/service/organizationIntegrity.js";
import {
    settingsUsernameRequest,
    settingsUsernameResponse,
} from "@/shared/types/dto-auth.js";
import { Dto } from "@/shared/types/dto.js";
import type { RequestAuthenticator } from "./requestAuthentication.js";

interface AccountOptions {
    db: PostgresJsDatabase;
    auth: Pick<
        RequestAuthenticator,
        "verifyUcan" | "registeredDevice" | "requireGuestOrLoggedIn"
    >;
}

export const accountRoutes: FastifyPluginCallbackZod<AccountOptions> = (
    api,
    { db, auth },
    done,
) => {
    api.post(
        "/account/username/change",
        {
            schema: {
                body: settingsUsernameRequest,
                response: { 200: settingsUsernameResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { deviceStatus } = await auth.registeredDevice({
                request,
                expectedUserId: request.body.expectedUserId,
            });
            return await changeSettingsUsername({
                db,
                userId: deviceStatus.userId,
                ...request.body,
            });
        },
    );

    api.post(
        "/user/username/update",
        { schema: { body: Dto.updateUsernameRequest } },
        async (request) => {
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            await submitUsernameChange({
                db,
                username: request.body.username,
                userId: deviceStatus.userId,
            });
        },
    );

    api.post(
        "/account/is-username-in-use",
        {
            schema: {
                body: Dto.checkUsernameInUseRequest,
                response: { 200: Dto.checkUsernameInUseResponse },
            },
        },
        async (request) => {
            return await checkUserNameInUse({
                db,
                username: request.body.username,
            });
        },
    );

    api.post(
        "/account/generate-unused-random-username",
        {
            schema: {
                response: { 200: Dto.generateUnusedRandomUsernameResponse },
            },
        },
        async (_request, reply) => {
            const username = await generateUnusedRandomUsername({ db });
            // Fastify sends bare strings as text unless explicitly serialized.
            return reply
                .type("application/json")
                .send(JSON.stringify(username));
        },
    );

    api.post(
        "/user/delete/review",
        {
            schema: {
                tags: ["user"],
                response: { 200: Dto.readAccountDeletionResponse },
            },
        },
        async (request, reply) => {
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            reply.header("Cache-Control", "private, no-store");
            return {
                blockingOrganizations: await readAccountDeletionBlockers({
                    db,
                    userId: deviceStatus.userId,
                }),
            };
        },
    );

    api.post(
        "/user/delete/outcome",
        {
            schema: {
                tags: ["user"],
                response: { 200: Dto.readAccountDeletionOutcomeResponse },
            },
        },
        async (request, reply) => {
            // A committed deletion revoked ordinary sessions. The original
            // device may read only the deletion outcome using its signed key.
            const { didWrite } = await auth.verifyUcan(request);
            reply.header("Cache-Control", "private, no-store");
            return await readAccountDeletionOutcome({ db, didWrite });
        },
    );

    api.post(
        "/user/delete",
        {
            schema: {
                response: {
                    200: Dto.deleteUserAccountResponse.options[0],
                    409: Dto.deleteUserAccountResponse.options[1],
                },
            },
        },
        async (request, reply) => {
            const { deviceStatus, didWrite } =
                await auth.requireGuestOrLoggedIn(request);
            try {
                const result = await deleteUserAccount({
                    db,
                    userId: deviceStatus.userId,
                    didWrite,
                });
                if (result.success) return result;
                return await reply.code(409).send(result);
            } catch (error) {
                // A concurrent admin removal can invalidate the earlier eligibility
                // result; the deferred database constraint is the final authority.
                if (
                    getGovernanceConstraint(error) ===
                    "organization_active_admin_required"
                ) {
                    return reply.code(409).send({
                        success: false,
                        reason: "last_active_organization_admin",
                    });
                }
                throw error;
            }
        },
    );
    done();
};
