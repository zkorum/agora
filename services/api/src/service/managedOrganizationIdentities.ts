import { inArray } from "drizzle-orm";
import type { ReplicaDatabase } from "@/shared-backend/db.js";
import { organizationHandleTable } from "@/shared-backend/schema.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import { toUnionUndefined } from "@/shared/shared.js";
import { resolveOrganizationLogoUrl } from "@/utils/organizationLogic.js";
import { organizationIdentityQuery } from "./explore/organizations.js";

export interface OrganizationDisplay {
    displayLanguage: SupportedDisplayLanguageCodes;
    mediaOrigin: string;
    baseImageServiceUrl: string;
}

// Unlike directory entries, authorized organizations can lack a public handle.
export function managedOrganizationQuery({
    db,
    displayLanguage,
}: Pick<OrganizationDisplay, "displayLanguage"> & { db: ReplicaDatabase }) {
    const { query, currentHandle } = organizationIdentityQuery({
        db,
        displayLanguage,
    });
    const identity = query
        .leftJoin(organizationHandleTable, currentHandle)
        .as("managed_identity");
    const fields = {
        id: identity.id,
        organizationSlugId: identity.organizationSlugId,
        displayName: identity.displayName,
        organizationHandle: identity.organizationHandle,
        logoSlugId: identity.logoSlugId,
        imagePath: identity.imagePath,
        isFullImagePath: identity.isFullImagePath,
    };
    return { identity, fields };
}

export function presentManagedOrganization({
    organizationSlugId,
    displayName,
    organizationHandle,
    logoSlugId,
    imagePath,
    isFullImagePath,
    mediaOrigin,
    baseImageServiceUrl,
}: Parameters<typeof resolveOrganizationLogoUrl>[0] & {
    organizationSlugId: string;
    displayName: string;
    organizationHandle: string | null;
}) {
    return {
        organizationSlugId,
        name: displayName,
        organizationHandle: toUnionUndefined(organizationHandle),
        imageUrl: resolveOrganizationLogoUrl({
            logoSlugId,
            imagePath,
            isFullImagePath,
            mediaOrigin,
            baseImageServiceUrl,
        }),
    };
}

export async function organizationIdentities({
    db,
    organizationIds,
    ...display
}: OrganizationDisplay & { db: ReplicaDatabase; organizationIds: number[] }) {
    const { identity, fields } = managedOrganizationQuery({ db, ...display });
    const rows = organizationIds.length
        ? await db
              .select(fields)
              .from(identity)
              .where(inArray(identity.id, [...new Set(organizationIds)]))
              .orderBy(identity.displayName, identity.organizationSlugId)
        : [];
    return new Map(
        rows.map((row) => [
            row.id,
            presentManagedOrganization({ ...display, ...row }),
        ]),
    );
}
