import { and, eq, isNull, lt, or } from "drizzle-orm";
import type { ReplicaDatabase } from "@/shared-backend/db.js";
import {
    projectContentTable,
    projectPublicSlugTable,
    projectTable,
} from "@/shared-backend/schema.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import { projectListedForDiscovery } from "../conversationDiscovery.js";

export interface ExploreReader {
    db: ReplicaDatabase;
    displayLanguage: SupportedDisplayLanguageCodes;
    baseImageServiceUrl: string;
    mediaOrigin: string;
    requirePublicAddress?: true;
}

export const currentProjectAddress = and(
    eq(projectPublicSlugTable.projectId, projectTable.id),
    eq(projectPublicSlugTable.isCurrent, true),
);

export function directoryProject() {
    return and(
        projectListedForDiscovery(),
        isNull(projectTable.autoProvisionedForOrganizationId),
        eq(projectContentTable.projectId, projectTable.id),
        isNull(projectContentTable.deletedAt),
    );
}

export function literalSearch(query: string) {
    return `%${query.trim().replace(/[\\%_]/g, "\\$&")}%`;
}

export interface ProjectPosition {
    createdAt: Date;
    projectId: number;
}

export function olderProject(position: ProjectPosition) {
    return or(
        lt(projectTable.createdAt, position.createdAt),
        and(
            eq(projectTable.createdAt, position.createdAt),
            lt(projectTable.id, position.projectId),
        ),
    );
}
