import { and, eq, isNotNull, isNull } from "drizzle-orm";
import {
    conversationTable,
    projectContentTable,
    projectTable,
} from "@/shared-backend/schema.js";

export const activeProjectContent = and(
    eq(projectContentTable.id, projectTable.currentContentId),
    eq(projectContentTable.projectId, projectTable.id),
    isNull(projectContentTable.deletedAt),
);

// An unlisted project can still have an accessible standalone activity.
export const publishedConversation = and(
    eq(conversationTable.isImporting, false),
    isNotNull(conversationTable.currentContentId),
    isNull(conversationTable.deletedAt),
    isNull(projectTable.deletedAt),
);
