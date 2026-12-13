import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import {
    createPremiumFeatureEntitlement,
    listPremiumFeatureEntitlements,
    revokePremiumFeatureEntitlement,
    updatePremiumFeatureEntitlement,
} from "@/service/premiumEntitlement.js";
import { resolveConversationCreateTarget } from "@/service/projectAccess.js";
import { getAutoProvisionedDefaultLanguage } from "@/service/projectLanguage.js";
import { Dto } from "@/shared/types/dto.js";
import { nowZeroMs } from "@/shared/util.js";
import type { createManagementAccess } from "./managementAccess.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";

interface PremiumOptions {
    db: PostgresJsDatabase;
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
    requireSiteOrgAdmin: ReturnType<
        typeof createManagementAccess
    >["requireSiteOrgAdmin"];
}

export const premiumRoutes: FastifyPluginCallbackZod<PremiumOptions> = (
    api,
    { db, auth, requireSiteOrgAdmin },
    done,
) => {
    api.post(
        "/premium-feature/access/check",
        {
            schema: {
                body: Dto.checkPremiumFeatureAccessRequest,
                response: { 200: Dto.checkPremiumFeatureAccessResponse },
            },
        },
        async (request) => {
            await resolveConversationCreateTarget({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                postAsOrganizationSlug: request.body.postAsOrganization,
                autoProvisionedDefaultLanguage:
                    getAutoProvisionedDefaultLanguage({
                        storedUserDisplayLanguage: undefined,
                        currentDisplayLanguage:
                            getRequestDisplayLanguage(request),
                    }),
            });
            return { hasAccess: true };
        },
    );

    api.post(
        "/administrator/premium-entitlement/list",
        {
            schema: {
                body: Dto.listPremiumFeatureEntitlementsRequest,
                response: { 200: Dto.listPremiumFeatureEntitlementsResponse },
            },
        },
        async (request) => {
            await requireSiteOrgAdmin(request);
            return await listPremiumFeatureEntitlements({ db });
        },
    );

    api.post(
        "/administrator/premium-entitlement/create",
        { schema: { body: Dto.createPremiumFeatureEntitlementRequest } },
        async (request) => {
            await createPremiumFeatureEntitlement({
                db,
                data: request.body,
                adminUserId: await requireSiteOrgAdmin(request),
                now: nowZeroMs(),
            });
        },
    );

    api.post(
        "/administrator/premium-entitlement/update",
        { schema: { body: Dto.updatePremiumFeatureEntitlementRequest } },
        async (request) => {
            await updatePremiumFeatureEntitlement({
                db,
                data: request.body,
                adminUserId: await requireSiteOrgAdmin(request),
                now: nowZeroMs(),
            });
        },
    );

    api.post(
        "/administrator/premium-entitlement/revoke",
        { schema: { body: Dto.revokePremiumFeatureEntitlementRequest } },
        async (request) => {
            await revokePremiumFeatureEntitlement({
                db,
                entitlementId: request.body.entitlementId,
                adminUserId: await requireSiteOrgAdmin(request),
                now: nowZeroMs(),
            });
        },
    );
    done();
};
