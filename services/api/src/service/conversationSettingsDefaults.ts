import { eq, exists } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { organizationRolesWithCapability } from "@/shared/organizationAccess.js";
import { projectTable } from "@/shared-backend/schema.js";
import { eligibleOwners } from "./draftManagementAccess.js";
import {
    getProjectLanguageSettings,
    hasProjectParticipantContactEmail,
} from "./projectAccess.js";
import { getManualMultilingualSettingsFromProjectLanguageSettings } from "./translationLanguageSetting.js";

export async function readConversationSettingsDefaults({
    db,
    userId,
    projectId,
}: {
    db: PostgresJsDatabase;
    userId: string;
    projectId: number;
}) {
    const projects = await db
        .select({
            directoryVisibility: projectTable.directoryVisibility,
            preModerationEnabled: projectTable.preModerationEnabled,
            emailUpdatesEnabled:
                projectTable.conversationEmailUpdateDefaultEnabled,
            canConfigureEmailUpdates: exists(
                eligibleOwners({
                    db,
                    userId,
                    roles: organizationRolesWithCapability(
                        "conversation_email_update",
                    ),
                }),
            ).mapWith(Boolean),
        })
        .from(projectTable)
        .where(eq(projectTable.id, projectId));
    const project = projects.at(0);
    if (!project) throw new Error("Missing project for activity settings");
    const languageSettings = await getProjectLanguageSettings({
        db,
        projectId,
    });
    return {
        ...project,
        language: getManualMultilingualSettingsFromProjectLanguageSettings({
            languageSettings,
        }),
        hasContactEmail: await hasProjectParticipantContactEmail({
            db,
            projectId,
        }),
    };
}
