import {
    and,
    countDistinct,
    desc,
    eq,
    inArray,
    lt,
    notInArray,
    or,
} from "drizzle-orm";
import {
    projectContentTable as content,
    projectTable as project,
} from "@/shared-backend/schema.js";
import { weeklyContributors } from "./activity.js";
import {
    directoryProject,
    olderProject,
    type ExploreReader,
    type ProjectPosition,
} from "./directory.js";
import { readExploreProjects, type ProjectCursor } from "./projects.js";

export interface ActiveProjectCursor extends ProjectPosition {
    asOf: Date;
    weeklyParticipantCount: number;
}

export interface NewProjectCursor {
    project: ProjectCursor;
    activePreviewIds: number[];
}

export async function rankActiveProjects({
    reader,
    limit,
    cursor,
}: {
    reader: ExploreReader;
    limit: number;
    cursor?: ActiveProjectCursor;
}) {
    // Keep the seven-day window fixed while the reader pages through it.
    const asOf = cursor?.asOf ?? new Date();
    const weekly = weeklyContributors({ db: reader.db, asOf });
    const participantCount = countDistinct(weekly.userId);
    const rows = await reader.db
        .select({
            id: project.id,
            slug: project.slug,
            createdAt: project.createdAt,
            weeklyParticipantCount: participantCount,
        })
        .from(weekly)
        .innerJoin(project, eq(project.id, weekly.projectId))
        .innerJoin(content, eq(content.id, project.currentContentId))
        .where(directoryProject())
        .groupBy(project.id, project.slug, project.createdAt)
        .having(
            cursor &&
                or(
                    lt(participantCount, cursor.weeklyParticipantCount),
                    and(
                        eq(participantCount, cursor.weeklyParticipantCount),
                        olderProject(cursor),
                    ),
                ),
        )
        .orderBy(
            desc(participantCount),
            desc(project.createdAt),
            desc(project.id),
        )
        .limit(limit + 1);
    const ranked = rows.slice(0, limit);
    const last = ranked.at(-1);
    const nextCursor =
        last && rows.length > limit
            ? {
                  asOf,
                  weeklyParticipantCount: last.weeklyParticipantCount,
                  createdAt: last.createdAt,
                  projectId: last.id,
              }
            : undefined;
    return { ranked, nextCursor };
}

export async function readRankedCards({
    reader,
    ranked,
}: {
    reader: ExploreReader;
    ranked: Awaited<ReturnType<typeof rankActiveProjects>>["ranked"];
}) {
    if (!ranked.length) return [];
    const { projects } = await readExploreProjects({
        reader,
        scope: inArray(
            project.id,
            ranked.map((row) => row.id),
        ),
        limit: ranked.length,
    });
    const bySlug = new Map(projects.map((row) => [row.projectSlug, row]));
    return ranked.flatMap((row) => {
        const card = bySlug.get(row.slug);
        return card
            ? [{ ...card, weeklyParticipantCount: row.weeklyParticipantCount }]
            : [];
    });
}

export async function readNewProjects({
    reader,
    activePreviewIds,
    cursor,
    limit,
}: {
    reader: ExploreReader;
    activePreviewIds: number[];
    cursor?: ProjectCursor;
    limit: number;
}) {
    const page = await readExploreProjects({
        reader,
        scope: notInArray(project.id, activePreviewIds),
        cursor,
        limit,
    });
    // Preserve the initial preview exclusions even if weekly participation changes.
    return {
        projects: page.projects,
        nextCursor: page.nextCursor && {
            project: page.nextCursor,
            activePreviewIds,
        },
    };
}
