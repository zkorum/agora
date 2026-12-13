import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import type { OrganizationAccessCapability } from "@/shared/organizationAccess.js";
import { isSiteOrgAdminAccount } from "../authUtil.js";
import {
    getOrganizationIdsWithCapability,
    requireProjectCapabilityBySlug,
} from "../organizationAuthorization.js";
import { getProjectIdsWithCapability } from "../projectAccess.js";

interface Actor {
    db: PostgresJsDatabase;
    userId: string;
}

// Only legacy administrator routes grant site admins access across organizations.
// In list queries, undefined means unrestricted; an empty list means no access.
export async function getAdministrableProjectIds({ db, userId }: Actor) {
    const writer = getPrimaryDatabase(db);
    if (await isSiteOrgAdminAccount({ db: writer, userId })) return undefined;
    return await getProjectIdsWithCapability({
        db: writer,
        userId,
        capability: "project_update",
    });
}

interface OrganizationScope extends Actor {
    capability: OrganizationAccessCapability;
}

export async function getAdministrableOrganizationIds(
    scope: OrganizationScope,
) {
    const { db, userId } = scope;
    if (await isSiteOrgAdminAccount({ db: getPrimaryDatabase(db), userId }))
        return undefined;
    return await getOrganizationIdsWithCapability(scope);
}

export async function requireProjectDocumentUploadAccess(
    scope: Actor & { projectSlug: string },
) {
    const { db, userId } = scope;
    if (await isSiteOrgAdminAccount({ db: getPrimaryDatabase(db), userId }))
        return;
    await requireProjectCapabilityBySlug({
        ...scope,
        capability: "project_update",
    });
}
