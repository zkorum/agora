import { httpErrors } from "@fastify/sensible";
import {
    and,
    count,
    desc,
    eq,
    exists,
    ilike,
    isNotNull,
    isNull,
    lt,
    or,
    sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    projectContentTable,
    projectDocumentFileTable as file,
    projectDocumentLocalizationTable as localization,
    projectDocumentTable as document,
    projectTable as project,
} from "@/shared-backend/schema.js";
import {
    getDisplayLanguageFallbackChain,
    type SupportedDisplayLanguageCodes,
} from "@/shared/languages.js";
import type {
    FetchParticipantProjectDocumentsRequest,
    FetchParticipantProjectDocumentsResponse,
    ProjectPageDocument,
} from "@/shared/types/dto.js";
import { literalSearch } from "./explore/directory.js";
import { activeProjectContent } from "./participantConversationAccess.js";
import { hasProjectCapability } from "./projectAccess.js";
import { resolveProjectLink } from "./projectLinks.js";

const pageSize = 20;
const restricted = alias(file, "restricted_file");

export const listedDocumentProject = and(
    eq(project.directoryVisibility, "listed"),
    isNotNull(project.currentContentId),
    isNull(project.deletedAt),
);

export const publishedDocument = and(
    isNull(document.deletedAt),
    isNotNull(document.publishedAt),
);

export const availableDocumentFile = and(
    eq(file.status, "available"),
    isNull(file.deletedAt),
);

const participantFile = and(
    eq(file.projectDocumentId, document.id),
    eq(file.audience, "participant"),
    availableDocumentFile,
);
const activeLocalization = and(
    eq(localization.projectDocumentId, document.id),
    isNull(localization.deletedAt),
);

export async function countProjectDocuments({
    db,
    projectId,
}: {
    db: PostgresJsDatabase;
    projectId: number;
}) {
    const [result] = await db
        .select({ total: count() })
        .from(document)
        .innerJoin(
            project,
            and(eq(project.id, document.projectId), listedDocumentProject),
        )
        .innerJoin(file, participantFile)
        .where(
            and(
                eq(document.projectId, projectId),
                publishedDocument,
                exists(
                    db
                        .select({ id: localization.id })
                        .from(localization)
                        .where(activeLocalization),
                ),
            ),
        );
    return result.total;
}

interface DocumentReader {
    db: PostgresJsDatabase;
    projectId: number;
    displayLanguageCode: SupportedDisplayLanguageCodes;
    requesterUserId: string | undefined;
}

async function readDocuments({
    db,
    projectId,
    displayLanguageCode,
    requesterUserId,
    page,
}: DocumentReader & {
    page?: FetchParticipantProjectDocumentsRequest;
}): Promise<FetchParticipantProjectDocumentsResponse["documents"]> {
    // A soft-deleted cursor still locates its position when a report is removed
    // between pages. Keep the internal ordering key out of the public API.
    const cursor = page?.cursor;
    const positions = cursor
        ? await db
              .select({ createdAt: document.createdAt, id: document.id })
              .from(document)
              .where(
                  and(
                      eq(document.publicId, cursor),
                      eq(document.projectId, projectId),
                  ),
              )
              .limit(1)
        : [];
    const after = positions.at(0);
    if (cursor && !after)
        throw httpErrors.conflict("Project documents changed");

    const canReadRestricted =
        requesterUserId !== undefined &&
        (await hasProjectCapability({
            db,
            projectId,
            userId: requesterUserId,
            capability: "project_view_restricted_documents",
        }));
    const languages = getDisplayLanguageFallbackChain({
        languageCode: displayLanguageCode,
    });
    // Pick one displayed name before filtering and paginating, including when
    // the preferred language is missing.
    const title = db
        .select({
            name: localization.name,
            languageCode: localization.languageCode,
        })
        .from(localization)
        .where(activeLocalization)
        .orderBy(
            ...languages.map((language) =>
                desc(eq(localization.languageCode, language)),
            ),
            desc(eq(localization.languageCode, document.defaultLanguageCode)),
            localization.id,
        )
        .limit(1)
        .as("document_title");
    const query = db
        .select({
            documentId: document.publicId,
            name: title.name,
            languageCode: title.languageCode,
            participant: {
                contentType: file.contentType,
                byteSize: file.byteSize,
            },
            owner: {
                contentType: restricted.contentType,
                byteSize: restricted.byteSize,
            },
        })
        .from(document)
        .innerJoin(
            project,
            and(eq(project.id, document.projectId), listedDocumentProject),
        )
        .innerJoin(file, participantFile)
        .innerJoinLateral(title, sql`true`)
        .leftJoin(
            restricted,
            canReadRestricted
                ? and(
                      eq(restricted.projectDocumentId, document.id),
                      eq(restricted.audience, "owner"),
                      eq(restricted.status, "available"),
                      isNull(restricted.deletedAt),
                  )
                : sql`false`,
        )
        .where(
            and(
                eq(document.projectId, projectId),
                publishedDocument,
                page?.search
                    ? ilike(title.name, literalSearch(page.search))
                    : undefined,
                after &&
                    or(
                        lt(document.createdAt, after.createdAt),
                        and(
                            eq(document.createdAt, after.createdAt),
                            lt(document.id, after.id),
                        ),
                    ),
            ),
        )
        .orderBy(desc(document.createdAt), desc(document.id));
    const rows = await (page ? query.limit(pageSize + 1) : query);
    return rows.map(({ participant, owner, ...metadata }) => ({
        ...metadata,
        versions: {
            participant: { audience: "participant", ...participant },
            owner: owner ? { audience: "owner", ...owner } : undefined,
        },
    }));
}

/** Vue's project shell still embeds its complete, smaller document DTO. */
export async function fetchProjectPageDocuments(
    reader: DocumentReader,
): Promise<ProjectPageDocument[]> {
    const rows = await readDocuments(reader);
    return rows.map(({ versions: { participant, owner }, ...metadata }) => ({
        ...metadata,
        versions: {
            participant: {
                audience: participant.audience,
                contentType: participant.contentType,
            },
            owner: owner && {
                audience: owner.audience,
                contentType: owner.contentType,
            },
        },
    }));
}

export async function fetchParticipantProjectDocuments({
    db,
    request,
    displayLanguageCode,
    requesterUserId,
}: Omit<DocumentReader, "projectId"> & {
    request: FetchParticipantProjectDocumentsRequest;
}): Promise<FetchParticipantProjectDocumentsResponse> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const link = await resolveProjectLink({
                db: tx,
                reference: request.projectAddress,
            });
            if (!link) throw httpErrors.notFound("Project not found");
            const projects = await tx
                .select({
                    slug: project.slug,
                    identity: projectContentTable.publicId,
                })
                .from(project)
                .innerJoin(projectContentTable, activeProjectContent)
                .where(
                    and(eq(project.id, link.projectId), listedDocumentProject),
                );
            const current = projects.at(0);
            if (!current) throw httpErrors.notFound("Project not found");
            if (current.identity !== request.expectedIdentity)
                throw httpErrors.conflict("Project changed");
            const rows = await readDocuments({
                db: tx,
                projectId: link.projectId,
                displayLanguageCode,
                requesterUserId,
                page: request,
            });
            const documents = rows.slice(0, pageSize);
            return {
                projectSlug: current.slug,
                documents,
                nextCursor:
                    rows.length > pageSize
                        ? documents.at(-1)?.documentId
                        : undefined,
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}
