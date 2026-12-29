import { and, eq, inArray, isNull, notInArray, or, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { z } from "zod";
import { organizationRolesWithCapability } from "@/shared/organizationAccess.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    conversationTable,
    emailTable,
    inboxEventTable,
    notificationTable,
    organizationMembershipTable as member,
    organizationTable,
    projectOrganizationOwnershipTable as owner,
    projectTable,
    userTable,
} from "@/shared-backend/schema.js";
import { activeManagementAccount } from "./authUtil.js";
import { publishedConversation } from "./participantConversationAccess.js";

const id = z.int().positive();
const reference = z.union([
    z.strictObject({ userId: z.uuid() }),
    z.strictObject({ eventIds: z.array(z.uuid()).max(32) }),
    z.strictObject({ notificationIds: z.array(id).max(32) }),
    z.strictObject({ emailId: id }),
    z.strictObject({ conversationId: id }),
    z.strictObject({ targetOrganizationId: id }),
]);

export async function inboxRefreshRecipients({
    db,
    rows,
}: {
    db: PostgresJsDatabase;
    rows: readonly { eventType: string; payload: unknown }[];
}) {
    const recipients = new Set<string>();
    const management = new Set<string>();
    const events = new Set<string>();
    const notifications = new Set<number>();
    const emails = new Set<number>();
    const conversations = new Set<number>();
    const organizations = new Set<number>();
    for (const row of rows) {
        if (row.eventType !== "inbox_changed") continue;
        const ref = reference.safeParse(row.payload).data;
        if (!ref) continue;
        if ("userId" in ref) recipients.add(ref.userId);
        else if ("eventIds" in ref) {
            for (const eventId of ref.eventIds) events.add(eventId);
        } else if ("notificationIds" in ref) {
            for (const notificationId of ref.notificationIds)
                notifications.add(notificationId);
        } else if ("emailId" in ref) emails.add(ref.emailId);
        else if ("conversationId" in ref) conversations.add(ref.conversationId);
        else organizations.add(ref.targetOrganizationId);
    }

    if (
        !events.size &&
        !notifications.size &&
        !emails.size &&
        !conversations.size &&
        !organizations.size
    )
        return { recipients, management };
    const primary = getPrimaryDatabase(db);
    const personal = primary
        .select({
            userId: inboxEventTable.userId,
            management:
                sql<boolean>`${notInArray(inboxEventTable.kind, ["invitation_accepted", "invitation_declined"])}`.as(
                    "management",
                ),
        })
        .from(inboxEventTable)
        .where(inArray(inboxEventTable.id, [...events]))
        .unionAll(
            primary
                .select({
                    userId: notificationTable.userId,
                    management: sql<boolean>`false`.as("management"),
                })
                .from(notificationTable)
                .where(inArray(notificationTable.id, [...notifications])),
        )
        .unionAll(
            primary
                .select({
                    userId: emailTable.userId,
                    management: sql<boolean>`false`.as("management"),
                })
                .from(emailTable)
                .where(
                    and(
                        inArray(emailTable.id, [...emails]),
                        eq(emailTable.isDeleted, false),
                    ),
                ),
        );
    const affectedOwners = primary
        .select({ id: owner.organizationId })
        .from(owner)
        .innerJoin(projectTable, eq(projectTable.id, owner.projectId))
        .innerJoin(
            conversationTable,
            eq(conversationTable.projectId, projectTable.id),
        )
        .where(
            and(
                inArray(conversationTable.id, [...conversations]),
                isNull(owner.deletedAt),
                publishedConversation,
            ),
        );
    const moderators = and(
        inArray(member.organizationId, affectedOwners),
        inArray(
            member.role,
            organizationRolesWithCapability("conversation_moderate"),
        ),
    );
    const administrators = and(
        inArray(member.organizationId, [...organizations]),
        inArray(
            member.role,
            organizationRolesWithCapability(
                "project_manage_owner_organizations",
            ),
        ),
    );
    const users =
        !conversations.size && !organizations.size
            ? await personal
            : await personal.unionAll(
                  primary
                      .select({
                          userId: member.userId,
                          management: sql<boolean>`${moderators}`.as(
                              "management",
                          ),
                      })
                      .from(member)
                      .innerJoin(userTable, eq(userTable.id, member.userId))
                      .innerJoin(
                          organizationTable,
                          eq(organizationTable.id, member.organizationId),
                      )
                      .where(
                          and(
                              activeManagementAccount(),
                              isNull(member.deletedAt),
                              isNull(organizationTable.deletedAt),
                              or(moderators, administrators),
                          ),
                      ),
              );
    for (const row of users) {
        recipients.add(row.userId);
        if (row.management) management.add(row.userId);
    }
    return { recipients, management };
}
