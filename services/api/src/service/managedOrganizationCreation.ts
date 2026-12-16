import { httpErrors } from "@fastify/sensible";
import { and, eq, inArray, isNull } from "drizzle-orm";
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
import {
    type createManagedOrganizationRequest,
    type createManagedOrganizationResponse,
    organizationHandleFromName,
} from "@/shared/types/organization-creation.js";
import { tryMakeOrganizationHandleCurrent } from "./organizationHandles.js";
import { setOrganizationMembershipRole } from "./projectAccess.js";

function numberedAddress({ base, attempt }: { base: string; attempt: number }) {
    if (attempt === 1) return base;
    const suffix = `-${String(attempt)}`;
    return (
        base
            .slice(0, MAX_LENGTH_NAME_CREATOR - suffix.length)
            .replace(/-$/, "") + suffix
    );
}

// Check reserved handles too, including organizations not listed in Explore.
// The create transaction still has to claim the exact choice under contention.
export async function suggestOrganizationHandle({
    db,
    organizationHandle,
}: {
    db: PostgresJsDatabase;
    organizationHandle: string;
}) {
    const batchSize = 32;
    for (let start = 1; ; start += batchSize) {
        const candidates = Array.from({ length: batchSize }, (_, offset) =>
            numberedAddress({
                base: organizationHandle,
                attempt: start + offset,
            }),
        );
        const rows = await getPrimaryDatabase(db)
            .select({ handle: organizationHandleTable.handle })
            .from(organizationHandleTable)
            .where(inArray(organizationHandleTable.handle, candidates));
        const taken = new Set(rows.map(({ handle }) => handle));
        const available = candidates.find((handle) => !taken.has(handle));
        if (available) return { organizationHandle: available };
    }
}

export async function createManagedOrganization({
    db,
    userId,
    request: {
        organizationSlugId,
        displayName,
        defaultLanguageCode,
        organizationHandle,
    },
}: {
    db: PostgresJsDatabase;
    userId: string;
    request: z.infer<typeof createManagedOrganizationRequest>;
}): Promise<z.infer<typeof createManagedOrganizationResponse>> {
    const slugBase = organizationHandleFromName(displayName);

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
            const slug = numberedAddress({ base: slugBase, attempt });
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

            // The insert trigger allocates a handle from the legacy slug. Replace
            // it before commit, or roll the entire creation back if already taken.
            if (
                organizationHandle &&
                !(await tryMakeOrganizationHandleCurrent({
                    tx,
                    organizationId: organization.id,
                    handle: organizationHandle,
                }))
            ) {
                throw httpErrors.unprocessableEntity(
                    "Organization handle is taken",
                );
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
