import { httpErrors } from "@fastify/sensible";
import { inArray } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { z } from "zod";
import { ZodSupportedDisplayLanguageCodes } from "@/shared/languages.js";
import {
    exploreProjectPageRequest,
    exploreProjectPageResponse,
    exploreProjectSearch,
} from "@/shared/types/explore-projects.js";
import { publicProjectSlugSchema } from "@/shared/types/project-links.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { projectPublicSlugTable as address } from "@/shared-backend/schema.js";
import type { ExploreReader } from "./explore/directory.js";
import { readExploreProjects } from "./explore/projects.js";
import {
    rankActiveProjects,
    readNewProjects,
    readRankedCards,
} from "./explore/shelves.js";

type PageRequest = z.infer<typeof exploreProjectPageRequest>;
type Page = z.infer<typeof exploreProjectPageResponse>;
type ReaderSettings = Omit<ExploreReader, "db" | "requirePublicAddress">;
type Project = Awaited<
    ReturnType<typeof readExploreProjects>
>["projects"][number] & {
    weeklyParticipantCount?: number;
};

const position = {
    publicSlug: publicProjectSlugSchema,
    createdAt: z.iso.datetime(),
};
const locale = ZodSupportedDisplayLanguageCodes;
const cursorSchema = z.discriminatedUnion("kind", [
    z.strictObject({
        kind: z.literal("active"),
        locale,
        asOf: z.iso.datetime(),
        position: z
            .strictObject({
                ...position,
                weeklyParticipantCount: z.int().positive(),
            })
            .optional(),
    }),
    z.strictObject({
        kind: z.literal("new"),
        locale,
        exclude: z.array(publicProjectSlugSchema).max(4),
        position: z.strictObject(position).optional(),
    }),
    z.strictObject({
        kind: z.literal("search"),
        locale,
        query: exploreProjectSearch,
        position: z.strictObject({ ...position, titleMatch: z.boolean() }),
    }),
]);
type Cursor = z.infer<typeof cursorSchema>;

const pageSize = 24;

function encodeCursor(cursor: Cursor) {
    return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

function decodeCursor(after: string) {
    try {
        return cursorSchema.parse(
            JSON.parse(Buffer.from(after, "base64url").toString("utf8")),
        );
    } catch {
        throw httpErrors.badRequest("Invalid Explore continuation");
    }
}

function pageResult({
    rows,
    cursor,
}: {
    rows: Project[];
    cursor?: Cursor;
}): Page {
    return {
        projects: rows.map((row) => ({
            publicSlug: row.publicSlug,
            translation: row.translation,
            title: row.title,
            description: row.description,
            createdAt: row.createdAt.toISOString(),
            sourceVersion: row.sourceVersion,
            imageUrl: row.imageUrl,
            conversationCount: row.conversationCount,
            weeklyParticipantCount: row.weeklyParticipantCount,
            credits: row.credits.map(
                ({ role, displayName, organizationHandle, imageUrl }) => ({
                    role,
                    displayName,
                    organizationHandle,
                    imageUrl,
                }),
            ),
        })),
        next: cursor && encodeCursor(cursor),
    };
}

async function activePage({
    reader,
    limit,
    asOf,
    cursor,
}: {
    reader: ExploreReader;
    limit: number;
    asOf?: Date;
    cursor?: Parameters<typeof rankActiveProjects>[0]["cursor"];
}) {
    const active = await rankActiveProjects({ reader, limit, cursor, asOf });
    const { ranked, nextCursor } = active;
    const rows = await readRankedCards({ reader, ranked });
    const publicSlug = rows.at(-1)?.publicSlug;
    return {
        ranked,
        page: pageResult({
            rows,
            cursor:
                nextCursor && publicSlug
                    ? {
                          kind: "active",
                          locale: reader.displayLanguage,
                          asOf: nextCursor.asOf.toISOString(),
                          position: {
                              publicSlug,
                              createdAt: nextCursor.createdAt.toISOString(),
                              weeklyParticipantCount:
                                  nextCursor.weeklyParticipantCount,
                          },
                      }
                    : undefined,
        }),
        asOf: active.asOf,
    };
}

async function newestPage({
    reader,
    limit,
    exclude,
    activePreviewIds,
    cursor,
}: {
    reader: ExploreReader;
    limit: number;
    exclude: string[];
    activePreviewIds: number[];
    cursor?: Parameters<typeof readNewProjects>[0]["cursor"];
}) {
    const { projects, nextCursor } = await readNewProjects({
        reader,
        activePreviewIds,
        cursor,
        limit,
    });
    const publicSlug = projects.at(-1)?.publicSlug;
    return pageResult({
        rows: projects,
        cursor:
            nextCursor && publicSlug
                ? {
                      kind: "new",
                      locale: reader.displayLanguage,
                      exclude,
                      position: {
                          publicSlug,
                          createdAt: nextCursor.project.createdAt.toISOString(),
                      },
                  }
                : undefined,
    });
}

function readCurrentDirectory<T>({
    db,
    settings,
    read,
}: {
    db: PostgresJsDatabase;
    settings: ReaderSettings;
    read: (reader: ExploreReader) => Promise<T>;
}) {
    // Keep eligibility, card contents and the paired previews on one fresh snapshot.
    return getPrimaryDatabase(db).transaction(
        (tx) => read({ ...settings, db: tx, requirePublicAddress: true }),
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function fetchPublicExploreShelves({
    db,
    settings,
    previewSize,
}: {
    db: PostgresJsDatabase;
    settings: ReaderSettings;
    previewSize: 2 | 4;
}) {
    return await readCurrentDirectory({
        db,
        settings,
        read: async (reader) => {
            const {
                ranked,
                page: active,
                asOf,
            } = await activePage({ reader, limit: previewSize });
            const exclude = active.projects.map(
                (project) => project.publicSlug,
            );
            const newest = await newestPage({
                reader,
                limit: previewSize,
                exclude,
                activePreviewIds: ranked.map((project) => project.id),
            });
            const locale = reader.displayLanguage;
            return {
                active: {
                    ...active,
                    start:
                        active.next &&
                        encodeCursor({
                            kind: "active",
                            locale,
                            asOf: asOf.toISOString(),
                        }),
                },
                newest: {
                    ...newest,
                    start:
                        newest.next &&
                        encodeCursor({ kind: "new", locale, exclude }),
                },
            };
        },
    });
}

export async function fetchPublicExplorePage({
    db,
    settings,
    request,
}: {
    db: PostgresJsDatabase;
    settings: ReaderSettings;
    request: PageRequest;
}): Promise<Page> {
    const cursor = "after" in request ? decodeCursor(request.after) : undefined;
    if (
        cursor &&
        (cursor.kind !== request.kind ||
            cursor.locale !== settings.displayLanguage)
    )
        throw httpErrors.badRequest("Invalid Explore continuation");

    return await readCurrentDirectory({
        db,
        settings,
        read: async (reader) => {
            // Reservations survive a rename or unlisting. Resolve the original
            // position and exclusions without publishing any database or invitation IDs.
            const slugs = [
                ...(cursor?.position ? [cursor.position.publicSlug] : []),
                ...(cursor?.kind === "new" ? cursor.exclude : []),
            ];
            const reservations = slugs.length
                ? await reader.db
                      .select({
                          slug: address.slug,
                          projectId: address.projectId,
                      })
                      .from(address)
                      .where(inArray(address.slug, slugs))
                : [];
            const ids = new Map(
                reservations.map(({ slug, projectId }) => [slug, projectId]),
            );
            const anchor = cursor?.position;
            const projectId = anchor && ids.get(anchor.publicSlug);
            if (anchor && projectId === undefined)
                throw httpErrors.badRequest("Invalid Explore continuation");
            const position =
                anchor && projectId !== undefined
                    ? { projectId, createdAt: new Date(anchor.createdAt) }
                    : undefined;

            if (request.kind === "active") {
                const { page } = await activePage({
                    reader,
                    limit: pageSize,
                    asOf:
                        cursor?.kind === "active"
                            ? new Date(cursor.asOf)
                            : undefined,
                    cursor:
                        position && cursor?.kind === "active" && cursor.position
                            ? {
                                  ...position,
                                  asOf: new Date(cursor.asOf),
                                  weeklyParticipantCount:
                                      cursor.position.weeklyParticipantCount,
                              }
                            : undefined,
                });
                return page;
            }
            if (request.kind === "new") {
                if (cursor?.kind === "new") {
                    const activePreviewIds = cursor.exclude.map((slug) => {
                        const id = ids.get(slug);
                        if (id === undefined)
                            throw httpErrors.badRequest(
                                "Invalid Explore continuation",
                            );
                        return id;
                    });
                    return await newestPage({
                        reader,
                        limit: pageSize,
                        exclude: cursor.exclude,
                        activePreviewIds,
                        cursor: position && { ...position, titleMatch: false },
                    });
                }
                const { ranked } = await rankActiveProjects({
                    reader,
                    limit: "previewSize" in request ? request.previewSize : 4,
                });
                return await newestPage({
                    reader,
                    limit: pageSize,
                    exclude: ranked.map((project) => project.publicSlug),
                    activePreviewIds: ranked.map((project) => project.id),
                });
            }
            const searchCursor = cursor?.kind === "search" ? cursor : undefined;
            const query =
                "query" in request ? request.query : searchCursor?.query;
            if (query === undefined)
                throw httpErrors.badRequest("Invalid Explore continuation");
            const { projects, nextCursor } = await readExploreProjects({
                reader,
                query,
                limit: pageSize,
                cursor:
                    position && searchCursor
                        ? {
                              ...position,
                              titleMatch: searchCursor.position.titleMatch,
                          }
                        : undefined,
            });
            const publicSlug = projects.at(-1)?.publicSlug;
            return pageResult({
                rows: projects,
                cursor:
                    nextCursor && publicSlug
                        ? {
                              kind: "search",
                              locale: reader.displayLanguage,
                              query,
                              position: {
                                  publicSlug,
                                  createdAt: nextCursor.createdAt.toISOString(),
                                  titleMatch: nextCursor.titleMatch,
                              },
                          }
                        : undefined,
            });
        },
    });
}
