import { legacyEmailAccess } from "../legacyFeatureAccess.js";
import { and, eq, exists, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    organizationTable,
    projectContactTable,
    projectOrganizationOwnershipTable,
    projectTable,
} from "@/shared-backend/schema.js";
import type {
    AdminNoProjectEmailUpdatesConfiguration,
    GetAdminNoProjectEmailUpdatesResponse,
    UpdateAdminNoProjectEmailUpdatesRequest,
    UpdateAdminNoProjectEmailUpdatesResponse,
} from "@/shared/types/dto.js";
import { normalizeEmail } from "@/shared/types/zod-email.js";
import { authorizeOrganizationManagement } from "../organizationAuthorization.js";
import { lockActor } from "../projectOwnership.js";
import { getOrCreateDefaultProjectForOrganization } from "../projectAccess.js";
import { explicitlyEnabledConversations } from "../projectEmailContact.js";
import { canDeleteConversationEmailUpdateContact } from "./organizationEmailUpdatesLogic.js";

type NoProjectContainer = Awaited<ReturnType<typeof getNoProjectContainer>>;

function buildOrganizationEmailUpdateContextQuery({
    db,
    organizationSlug,
}: {
    db: PostgresJsDatabase;
    organizationSlug: string;
}) {
    return db
        .select({
            organizationId: organizationTable.id,
        })
        .from(organizationTable)
        .where(
            and(
                eq(organizationTable.slug, organizationSlug),
                isNull(organizationTable.deletedAt),
            ),
        )
        .limit(1);
}

async function getNoProjectContainer({
    db,
    organizationId,
}: {
    db: PostgresJsDatabase;
    organizationId: number;
}) {
    const rows = await db
        .select({
            projectId: projectTable.id,
            defaultEnabled: projectTable.conversationEmailUpdateDefaultEnabled,
            hasExplicitlyEnabledConversation: exists(
                explicitlyEnabledConversations({
                    db,
                    projectId: projectTable.id,
                }),
            ).mapWith(Boolean),
            contactId: projectContactTable.id,
            contactName: projectContactTable.firstName,
            contactEmail: projectContactTable.email,
        })
        .from(projectTable)
        .innerJoin(
            projectOrganizationOwnershipTable,
            and(
                eq(
                    projectOrganizationOwnershipTable.projectId,
                    projectTable.id,
                ),
                eq(
                    projectOrganizationOwnershipTable.organizationId,
                    organizationId,
                ),
                isNull(projectOrganizationOwnershipTable.deletedAt),
            ),
        )
        .leftJoin(
            projectContactTable,
            and(
                eq(projectContactTable.projectId, projectTable.id),
                isNull(projectContactTable.deletedAt),
            ),
        )
        .where(
            and(
                eq(
                    projectTable.legacyVueDefaultForOrganizationId,
                    organizationId,
                ),
                isNull(projectTable.deletedAt),
            ),
        )
        .limit(1);
    return rows.at(0);
}

async function lockNoProjectContainer({
    db,
    organizationId,
}: {
    db: PostgresTransaction;
    organizationId: number;
}): Promise<NoProjectContainer> {
    const projectRows = await db
        .select({
            projectId: projectTable.id,
        })
        .from(projectTable)
        .where(
            and(
                eq(
                    projectTable.legacyVueDefaultForOrganizationId,
                    organizationId,
                ),
                isNull(projectTable.deletedAt),
            ),
        )
        .limit(1)
        .for("update");
    const project = projectRows.at(0);
    if (project === undefined) {
        return undefined;
    }
    // Read ownership/contact with a fresh snapshot after the project lock wait.
    return await getNoProjectContainer({ db, organizationId });
}

function buildConfiguration(
    container: NoProjectContainer,
): AdminNoProjectEmailUpdatesConfiguration {
    if (container === undefined) {
        return {
            ...legacyEmailAccess,
            defaultEnabled: false,
            contact: undefined,
            canDeleteContact: true,
        };
    }
    const contact =
        container.contactEmail === null
            ? undefined
            : {
                  name: container.contactName ?? undefined,
                  email: container.contactEmail,
              };
    return {
        ...legacyEmailAccess,
        defaultEnabled: container.defaultEnabled,
        contact,
        canDeleteContact: canDeleteConversationEmailUpdateContact(container),
    };
}

export async function getAdminNoProjectEmailUpdates({
    db,
    userId,
    organizationSlug,
}: {
    db: PostgresJsDatabase;
    userId: string;
    organizationSlug: string;
}): Promise<GetAdminNoProjectEmailUpdatesResponse> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            await authorizeOrganizationManagement({
                db: tx,
                userId,
                organizationSlug,
                capability: "conversation_email_update",
            });
            const context = (
                await buildOrganizationEmailUpdateContextQuery({
                    db: tx,
                    organizationSlug,
                })
            ).at(0);
            if (context === undefined) {
                return { success: false, reason: "organization_not_found" };
            }
            const container = await getNoProjectContainer({
                db: tx,
                organizationId: context.organizationId,
            });
            return {
                success: true,
                configuration: buildConfiguration(container),
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function updateAdminNoProjectEmailUpdates({
    db,
    userId,
    request,
    now,
}: {
    db: PostgresJsDatabase;
    userId: string;
    request: UpdateAdminNoProjectEmailUpdatesRequest;
    now: Date;
}): Promise<UpdateAdminNoProjectEmailUpdatesResponse> {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        await lockActor({ db: tx, userId });
        const context = (
            await buildOrganizationEmailUpdateContextQuery({
                db: tx,
                organizationSlug: request.organizationSlug,
            }).for("update", { of: organizationTable })
        ).at(0);
        if (context === undefined) {
            return { success: false, reason: "organization_not_found" };
        }
        await authorizeOrganizationManagement({
            db: tx,
            userId,
            organizationSlug: request.organizationSlug,
            capability: "conversation_email_update",
        });
        let container = await lockNoProjectContainer({
            db: tx,
            organizationId: context.organizationId,
        });
        if (container === undefined && request.action !== "save_contact") {
            if (request.action === "set_default" && request.defaultEnabled)
                return {
                    success: false,
                    reason: "missing_participant_contact_email",
                };
            return {
                success: true,
                configuration: buildConfiguration(undefined),
            };
        }
        if (container === undefined) {
            await getOrCreateDefaultProjectForOrganization({
                db: tx,
                organizationId: context.organizationId,
            });
            container = await lockNoProjectContainer({
                db: tx,
                organizationId: context.organizationId,
            });
            if (container === undefined) {
                return { success: false, reason: "organization_not_found" };
            }
        }

        if (request.action === "delete_contact") {
            if (!canDeleteConversationEmailUpdateContact(container)) {
                return { success: false, reason: "contact_in_use" };
            }
            if (container.contactId !== null)
                await tx
                    .update(projectContactTable)
                    .set({ deletedAt: now, updatedAt: now })
                    .where(eq(projectContactTable.id, container.contactId));
            container.contactName = null;
            container.contactEmail = null;
        } else if (request.action === "save_contact") {
            const contactValues = {
                firstName: request.contact.name ?? null,
                email: normalizeEmail(request.contact.email),
                updatedAt: now,
            };
            if (container.contactId === null) {
                await tx.insert(projectContactTable).values({
                    projectId: container.projectId,
                    isFullImagePath: false,
                    ...contactValues,
                });
            } else {
                await tx
                    .update(projectContactTable)
                    .set(contactValues)
                    .where(eq(projectContactTable.id, container.contactId));
            }
            container.contactName = contactValues.firstName;
            container.contactEmail = contactValues.email;
        } else {
            if (request.defaultEnabled && !container.contactEmail)
                return {
                    success: false,
                    reason: "missing_participant_contact_email",
                };
            container.defaultEnabled = request.defaultEnabled;
        }
        await tx
            .update(projectTable)
            .set({
                ...(request.action === "set_default" && {
                    conversationEmailUpdateDefaultEnabled:
                        request.defaultEnabled,
                    conversationEmailUpdateDefaultUpdatedAt: now,
                    conversationEmailUpdateDefaultUpdatedByUserId: userId,
                }),
                updatedAt: now,
            })
            .where(eq(projectTable.id, container.projectId));

        return {
            success: true,
            configuration: buildConfiguration(container),
        };
    });
}
