import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getReplicaDatabase } from "@/shared-backend/db.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import {
    rankActiveProjects,
    readRankedCards,
    readNewProjects,
    type ActiveProjectCursor,
    type NewProjectCursor,
} from "./explore/shelves.js";
import {
    readExploreOrganizations,
    type OrganizationCursor,
} from "./explore/organizations.js";
import { readExploreProjects, type ProjectCursor } from "./explore/projects.js";
import type { ExploreReader } from "./explore/directory.js";

interface DirectoryContext {
    db: PostgresJsDatabase;
    displayLanguage: SupportedDisplayLanguageCodes;
    baseImageServiceUrl: string;
}

const pageSize = 24;
type ShelfContext = DirectoryContext & { previewSize?: 2 | 4 };

function directoryReader({
    db,
    displayLanguage,
    baseImageServiceUrl,
}: DirectoryContext): ExploreReader {
    return { db: getReplicaDatabase(db), displayLanguage, baseImageServiceUrl };
}

export async function fetchExploreShelves({
    previewSize = 4,
    ...context
}: ShelfContext) {
    const reader = directoryReader(context);
    const [active, organizations] = await Promise.all([
        rankActiveProjects({ reader, limit: previewSize }),
        readExploreOrganizations({ reader, limit: previewSize }),
    ]);
    const [activeProjects, newest] = await Promise.all([
        readRankedCards({ reader, ranked: active.ranked }),
        readNewProjects({
            reader,
            activePreviewIds: active.ranked.map((row) => row.id),
            limit: previewSize,
        }),
    ]);
    return {
        activeProjects,
        hasMoreActiveProjects: active.nextCursor !== undefined,
        newProjects: newest.projects,
        hasMoreNewProjects: newest.nextCursor !== undefined,
        organizations: organizations.organizations,
        hasMoreOrganizations: organizations.nextCursor !== undefined,
    };
}

export async function fetchActiveExploreProjects({
    cursor,
    ...context
}: DirectoryContext & { cursor?: ActiveProjectCursor }) {
    const reader = directoryReader(context);
    const page = await rankActiveProjects({ reader, limit: pageSize, cursor });
    return {
        projects: await readRankedCards({ reader, ranked: page.ranked }),
        nextCursor: page.nextCursor,
    };
}

export async function fetchNewExploreProjects({
    cursor,
    previewSize = 4,
    ...context
}: ShelfContext & { cursor?: NewProjectCursor }) {
    const reader = directoryReader(context);
    const activePreviewIds =
        cursor?.activePreviewIds ??
        (await rankActiveProjects({ reader, limit: previewSize })).ranked.map(
            (row) => row.id,
        );
    return readNewProjects({
        reader,
        activePreviewIds,
        cursor: cursor?.project,
        limit: pageSize,
    });
}

export async function fetchExploreOrganizations({
    cursor,
    query,
    ...context
}: DirectoryContext & { cursor?: OrganizationCursor; query?: string }) {
    return readExploreOrganizations({
        reader: directoryReader(context),
        query,
        cursor,
        limit: pageSize,
    });
}

export async function searchExploreDirectory({
    query,
    tab,
    projectCursor,
    organizationCursor,
    ...context
}: DirectoryContext & {
    query: string;
    tab: "all" | "projects" | "organizations";
    projectCursor?: ProjectCursor;
    organizationCursor?: OrganizationCursor;
}) {
    const reader = directoryReader(context);
    const [projects, organizations] = await Promise.all([
        tab === "organizations"
            ? undefined
            : readExploreProjects({
                  reader,
                  query,
                  cursor: projectCursor,
                  limit: pageSize,
              }),
        tab === "projects"
            ? undefined
            : readExploreOrganizations({
                  reader,
                  query,
                  cursor: organizationCursor,
                  limit: pageSize,
              }),
    ]);
    return {
        projects: projects?.projects ?? [],
        nextProjectCursor: projects?.nextCursor,
        organizations: organizations?.organizations ?? [],
        nextOrganizationCursor: organizations?.nextCursor,
    };
}

export async function fetchExploreOrganization({
    organizationSlug,
    query,
    cursor,
    ...context
}: DirectoryContext & {
    organizationSlug: string;
    query?: string;
    cursor?: ProjectCursor;
}) {
    const reader = directoryReader(context);
    const { organizations } = await readExploreOrganizations({
        reader,
        slug: organizationSlug,
        limit: 1,
    });
    const organization = organizations.at(0);
    if (!organization) return undefined;
    const projects = await readExploreProjects({
        reader,
        organizationSlug,
        query,
        cursor,
        limit: pageSize,
    });
    return { organization, ...projects };
}
