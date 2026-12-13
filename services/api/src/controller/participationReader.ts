import { httpErrors } from "@fastify/sensible";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyRequest } from "fastify";
import {
    getPersonalizationUserId,
    isSiteModeratorAccount,
} from "@/service/authUtil.js";
import type { createContentTranslationAvailabilityService } from "@/service/contentTranslationAvailability.js";
import { getRequestDisplayLanguage } from "./request.js";
import type { RequestAuthenticator } from "./requestAuthentication.js";
import type { ContentDisplayRequest } from "@/service/displayContent.js";

export function createLocalizedReader({
    auth,
    getContentDisplayLanguagePreferences,
}: {
    auth: Pick<RequestAuthenticator, "optionalDevice">;
    getContentDisplayLanguagePreferences: ReturnType<
        typeof createContentTranslationAvailabilityService
    >["getContentDisplayLanguagePreferences"];
}) {
    return async (request: FastifyRequest) => {
        // A signed read has a one-time UCAN. Reuse its identity for localization.
        const { didWrite, deviceStatus } = await auth.optionalDevice(request);
        const preferences = await getContentDisplayLanguagePreferences({
            personalizationUserId: getPersonalizationUserId(deviceStatus),
            headerDisplayLanguage: getRequestDisplayLanguage(request),
        });
        const displayPreferences: ContentDisplayRequest = {
            kind: "localized",
            ...preferences,
        };
        return { didWrite, displayPreferences };
    };
}

export async function requireSiteModerator({
    db,
    userId,
}: {
    db: PostgresJsDatabase;
    userId: string;
}) {
    if (!(await isSiteModeratorAccount({ db, userId }))) {
        throw httpErrors.unauthorized("User is not a site moderator");
    }
}
