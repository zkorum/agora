import { httpErrors } from "@fastify/sensible";
import { and, eq, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    organizationHandleTable,
    organizationLocalizationTable,
    organizationTable,
    userTable,
} from "@/shared-backend/schema.js";
import { MAX_LENGTH_NAME_CREATOR } from "@/shared/shared.js";
import type {
    createManagedOrganizationRequest,
    createManagedOrganizationResponse,
} from "@/shared/types/organization-creation.js";
import { setOrganizationMembershipRole } from "./projectAccess.js";

export async function createManagedOrganization({
    db,
    userId,
    request: { organizationSlugId, displayName, defaultLanguageCode },
}: {
    db: PostgresJsDatabase;
    userId: string;
    request: z.infer<typeof createManagedOrganizationRequest>;
}): Promise<z.infer<typeof createManagedOrganizationResponse>> {
    const slugBase =
        displayName
            .normalize("NFKD")
            .toLowerCase()
            .replace(/\p{M}/gu, "")
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "") || "organization";

    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const account = (
            await tx
                .select({ id: userTable.id })
                .from(userTable)
                .where(
                    and(
                        eq(userTable.id, userId),
                        eq(userTable.isDeleted, false),
                        isNull(userTable.authRestrictedAt),
                    ),
                )
                .for("no key update")
        ).at(0);
        if (!account) throw httpErrors.forbidden("Account is unavailable");

        for (let attempt = 1; ; attempt++) {
            const suffix = attempt === 1 ? "" : `-${String(attempt)}`;
            const slug =
                slugBase
                    .slice(0, MAX_LENGTH_NAME_CREATOR - suffix.length)
                    .replace(/-$/, "") + suffix;
            const organization = (
                await tx
                    .insert(organizationTable)
                    .values({
                        slugId: organizationSlugId,
                        slug,
                        displayName,
                        defaultLanguageCode,
                        directoryVisibility: "listed",
                        isFullImagePath: false,
                        description: "",
                    })
                    .onConflictDoNothing()
                    .returning({ id: organizationTable.id })
            ).at(0);
            if (!organization) {
                // A legacy slug collision can take a suffix. A used slug ID
                // identifies an existing attempt even if its organization was removed.
                const existing = (
                    await tx
                        .select({ id: organizationTable.id })
                        .from(organizationTable)
                        .where(eq(organizationTable.slugId, organizationSlugId))
                ).at(0);
                if (existing)
                    throw httpErrors.conflict(
                        "Organization creation ID is already in use",
                    );
                continue;
            }

            await tx.insert(organizationLocalizationTable).values({
                organizationId: organization.id,
                languageCode: defaultLanguageCode,
                displayName,
                description: "",
            });
            await setOrganizationMembershipRole({
                db: tx,
                userId,
                organizationId: organization.id,
                role: "admin",
            });
            const handle = (
                await tx
                    .select({
                        organizationHandle: organizationHandleTable.handle,
                    })
                    .from(organizationHandleTable)
                    .where(
                        and(
                            eq(
                                organizationHandleTable.organizationId,
                                organization.id,
                            ),
                            eq(organizationHandleTable.isCurrent, true),
                        ),
                    )
            ).at(0);
            if (!handle)
                throw httpErrors.internalServerError(
                    "Organization handle is unavailable",
                );
            return { organizationSlugId, ...handle };
        }
    });
}
