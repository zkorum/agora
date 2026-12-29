import { createHash } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import {
    and,
    asc,
    eq,
    gt,
    ilike,
    inArray,
    isNull,
    notExists,
    or,
    sql,
} from "drizzle-orm";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    organizationTable as organization,
    organizationHandleTable as handles,
    mediaAssetTable as mediaAsset,
    projectContactTable as contact,
    projectExternalOrganizationLocalizationTable as localization,
    projectExternalOrganizationTable as external,
    projectOrganizationAttributionTable as credit,
    projectTable as project,
} from "@/shared-backend/schema.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type {
    ProjectAttributionEditState,
    SaveProjectAttributionsRequest,
} from "@/shared/types/project-attributions.js";
import { zodHttpsUrl } from "@/shared/types/zod-url.js";
import { resolveOrganizationLogoUrl } from "@/utils/organizationLogic.js";
import { attachStagedMedia, type createManagedMedia } from "./managedMedia.js";
import { projectManagementMembership } from "./draftManagementAccess.js";
import { literalSearch } from "./explore/directory.js";
import { localizedOrganizations } from "./explore/organizations.js";
import {
    lockListedProjectOrganizations,
    withProjectOwnershipTransaction,
    type ProjectOwnershipDatabase,
} from "./projectOwnership.js";

interface Scope {
    userId: string;
    projectSlugId: string;
}
type CreditInput = SaveProjectAttributionsRequest["attributions"][number];
type ExternalInput = Extract<CreditInput, { source: "external" }>;

async function resolveProjectId({
    tx,
    userId,
    projectSlugId,
}: Scope & {
    tx: PostgresTransaction;
}) {
    const rows = await tx
        .select({ id: project.id })
        .from(project)
        .where(
            and(
                eq(project.slugId, projectSlugId),
                isNull(project.deletedAt),
                projectManagementMembership({ db: tx, userId }),
            ),
        );
    const row = rows.at(0);
    if (!row) throw httpErrors.notFound("Project not found");
    return row.id;
}

async function readCredits({
    tx,
    projectId,
    baseImageServiceUrl,
    mediaOrigin,
    uploadsEnabled,
}: {
    tx: PostgresTransaction;
    projectId: number;
    baseImageServiceUrl: string;
    mediaOrigin: string;
    uploadsEnabled: boolean;
}) {
    const rows = await tx
        .select({
            credit,
            organization: {
                slugId: organization.slugId,
                displayName: organization.displayName,
            },
            organizationHandle: handles.handle,
            external,
            imageAssetSlugId: mediaAsset.slugId,
        })
        .from(credit)
        .leftJoin(organization, eq(organization.id, credit.organizationId))
        .leftJoin(
            handles,
            and(
                eq(handles.organizationId, organization.id),
                eq(handles.isCurrent, true),
            ),
        )
        .leftJoin(external, eq(external.id, credit.externalOrganizationId))
        .leftJoin(mediaAsset, eq(mediaAsset.id, external.logoMediaAssetId))
        .where(and(eq(credit.projectId, projectId), isNull(credit.deletedAt)))
        .orderBy(asc(credit.role), asc(credit.sortOrder), asc(credit.id));
    const externalIds = rows.flatMap(({ external }) =>
        external ? [external.id] : [],
    );
    const variants = externalIds.length
        ? await tx
              .select()
              .from(localization)
              .where(
                  and(
                      inArray(localization.externalOrganizationId, externalIds),
                      isNull(localization.deletedAt),
                  ),
              )
              .orderBy(
                  asc(localization.externalOrganizationId),
                  asc(localization.languageCode),
              )
        : [];
    const revision = createHash("sha256")
        .update(
            JSON.stringify([
                rows.map(({ credit, external }) => [credit, external]),
                variants,
            ]),
        )
        .digest("hex");
    const attributions: ProjectAttributionEditState["attributions"] = [];
    for (const row of rows) {
        const identity = {
            attributionSlugId: row.credit.slugId,
            role: row.credit.role,
        };
        if (row.organization) {
            attributions.push({
                ...identity,
                source: "organization",
                organizationSlugId: row.organization.slugId,
                displayName: row.organization.displayName,
                organizationHandle: row.organizationHandle ?? undefined,
            });
        } else if (row.external) {
            const external = row.external;
            const localizations = variants.filter(
                (item) => item.externalOrganizationId === external.id,
            );
            const original = localizations.find(
                (item) => item.languageCode === external.defaultLanguageCode,
            );
            attributions.push({
                ...identity,
                source: "external",
                defaultLanguageCode: external.defaultLanguageCode,
                displayName: original?.displayName ?? external.displayName,
                description:
                    original?.description ?? external.description ?? "",
                websiteUrl: zodHttpsUrl.safeParse(
                    original?.websiteUrl ?? external.websiteUrl,
                ).data,
                imageAssetSlugId: row.imageAssetSlugId ?? undefined,
                imageUrl: resolveOrganizationLogoUrl({
                    ...external,
                    imagePath: original?.imagePath ?? external.imagePath,
                    isFullImagePath: original?.imagePath
                        ? original.isFullImagePath
                        : external.isFullImagePath,
                    baseImageServiceUrl,
                    mediaOrigin,
                    logoSlugId: row.imageAssetSlugId,
                }),
                localizations: localizations
                    .filter(
                        ({ languageCode }) =>
                            languageCode !== external.defaultLanguageCode,
                    )
                    .map(({ languageCode, displayName }) => ({
                        languageCode,
                        displayName,
                    })),
            });
        }
    }
    return {
        rows,
        variants,
        state: { revision, attributions, uploadsEnabled },
    };
}

async function saveExternal({
    tx,
    projectId,
    input,
    existing,
    variants,
    shared,
    userId,
}: {
    tx: PostgresTransaction;
    projectId: number;
    input: ExternalInput;
    existing: typeof external.$inferSelect | null;
    variants: (typeof localization.$inferSelect)[];
    shared: boolean;
    userId: string;
}) {
    const { defaultLanguageCode, displayName, description, websiteUrl } = input;
    const imageChange = input.imageChange;
    const logoMediaAssetId =
        imageChange?.kind === "replace"
            ? await attachStagedMedia({
                  tx,
                  projectId,
                  userId,
                  assetSlugId: imageChange.assetSlugId,
              })
            : imageChange?.kind === "remove"
              ? null
              : existing?.logoMediaAssetId;
    const values = {
        projectId,
        defaultLanguageCode,
        displayName,
        description,
        websiteUrl: websiteUrl ?? null,
        logoMediaAssetId,
        imagePath: imageChange ? null : existing?.imagePath,
        isFullImagePath: imageChange ? false : existing?.isFullImagePath,
    };
    const savedRows =
        existing && !shared
            ? await tx
                  .update(external)
                  .set({ ...values, updatedAt: new Date() })
                  .where(eq(external.id, existing.id))
                  .returning({ id: external.id })
            : await tx
                  .insert(external)
                  .values(values)
                  .returning({ id: external.id });
    const saved = savedRows.at(0);
    if (!saved) throw httpErrors.conflict("Project credit changed");
    const originals = { languageCode: defaultLanguageCode, displayName };
    const localizations = [originals, ...input.localizations];
    if (existing && !shared) {
        await tx
            .update(localization)
            .set({ deletedAt: new Date() })
            .where(
                and(
                    eq(localization.externalOrganizationId, saved.id),
                    isNull(localization.deletedAt),
                ),
            );
    }
    await tx.insert(localization).values(
        localizations.map((item) => {
            const previous = variants.find(
                ({ languageCode }) => languageCode === item.languageCode,
            );
            const original = item.languageCode === defaultLanguageCode;
            return {
                ...item,
                externalOrganizationId: saved.id,
                description: original
                    ? description
                    : (previous?.description ?? ""),
                websiteUrl: original ? values.websiteUrl : previous?.websiteUrl,
                imagePath: original && imageChange ? null : previous?.imagePath,
                logoMediaAssetId:
                    original && imageChange ? null : previous?.logoMediaAssetId,
                isFullImagePath:
                    original && imageChange ? false : previous?.isFullImagePath,
            };
        }),
    );
    return saved.id;
}

export async function retireUnusedExternalOrganizations({
    tx,
    projectId,
    externalIds,
    now,
}: {
    tx: PostgresTransaction;
    projectId: number;
    externalIds: number[];
    now: Date;
}) {
    if (!externalIds.length) return;
    const retired = await tx
        .update(external)
        .set({ deletedAt: now, updatedAt: now })
        .where(
            and(
                eq(external.projectId, projectId),
                inArray(external.id, externalIds),
                isNull(external.deletedAt),
                notExists(
                    tx
                        .select({ id: credit.id })
                        .from(credit)
                        .where(
                            and(
                                eq(credit.externalOrganizationId, external.id),
                                isNull(credit.deletedAt),
                            ),
                        ),
                ),
                notExists(
                    tx
                        .select({ id: contact.id })
                        .from(contact)
                        .where(
                            and(
                                eq(contact.externalOrganizationId, external.id),
                                isNull(contact.deletedAt),
                            ),
                        ),
                ),
            ),
        )
        .returning({ id: external.id });
    if (!retired.length) return;
    await tx
        .update(localization)
        .set({ deletedAt: now, updatedAt: now })
        .where(
            and(
                inArray(
                    localization.externalOrganizationId,
                    retired.map(({ id }) => id),
                ),
                isNull(localization.deletedAt),
            ),
        );
}

export function createProjectAttributionEditor({
    db,
    baseImageServiceUrl,
    mediaOrigin,
    media,
}: {
    db: ProjectOwnershipDatabase;
    baseImageServiceUrl: string;
    mediaOrigin: string;
    media: ReturnType<typeof createManagedMedia>;
}) {
    const primary = getPrimaryDatabase(db);
    const presentation = {
        baseImageServiceUrl,
        mediaOrigin,
        uploadsEnabled: media.enabled,
    };
    return {
        read(scope: Scope) {
            return primary.transaction(
                async (tx) => {
                    const projectId = await resolveProjectId({ tx, ...scope });
                    return (
                        await readCredits({ tx, projectId, ...presentation })
                    ).state;
                },
                { isolationLevel: "repeatable read", accessMode: "read only" },
            );
        },
        async upload({
            file,
            assetSlugId,
            ...scope
        }: Scope & { file: File; assetSlugId: string }) {
            const projectId = await primary.transaction((tx) =>
                resolveProjectId({ tx, ...scope }),
            );
            return await media.stage({
                purpose: "logo",
                file,
                assetSlugId,
                projectId,
                userId: scope.userId,
            });
        },
        search({
            query,
            after,
            displayLanguage,
            ...scope
        }: Scope & {
            query: string;
            after?: string;
            displayLanguage: SupportedDisplayLanguageCodes;
        }) {
            return primary.transaction(
                async (tx) => {
                    await resolveProjectId({ tx, ...scope });
                    const eligible = localizedOrganizations({
                        db: tx,
                        displayLanguage,
                        listedOnly: true,
                    });
                    const rows = await tx
                        .select({
                            organizationSlugId: eligible.slugId,
                            displayName: eligible.displayName,
                            organizationHandle: handles.handle,
                        })
                        .from(eligible)
                        .leftJoin(
                            handles,
                            and(
                                eq(handles.organizationId, eligible.id),
                                eq(handles.isCurrent, true),
                            ),
                        )
                        .where(
                            and(
                                query
                                    ? or(
                                          ilike(
                                              eligible.displayName,
                                              literalSearch(query),
                                          ),
                                          ilike(
                                              handles.handle,
                                              literalSearch(
                                                  query.replace(/^@/, ""),
                                              ),
                                          ),
                                      )
                                    : undefined,
                                after ? gt(eligible.slugId, after) : undefined,
                            ),
                        )
                        .orderBy(asc(eligible.slugId))
                        .limit(31);
                    const organizations = rows.slice(0, 30).map((row) => ({
                        ...row,
                        organizationHandle: row.organizationHandle ?? undefined,
                    }));
                    return {
                        organizations,
                        next:
                            rows.length > 30
                                ? organizations.at(-1)?.organizationSlugId
                                : undefined,
                    };
                },
                { isolationLevel: "repeatable read", accessMode: "read only" },
            );
        },
        save({
            input,
            userId,
        }: {
            input: SaveProjectAttributionsRequest;
            userId: string;
        }) {
            return withProjectOwnershipTransaction({
                db,
                operation: async (tx) => {
                    const scope = {
                        tx,
                        userId,
                        projectSlugId: input.projectSlugId,
                    };
                    const projectId = await resolveProjectId(scope);
                    const organizationSlugs = input.attributions.flatMap(
                        (item) =>
                            item.source === "organization"
                                ? [item.organizationSlugId]
                                : [],
                    );
                    const organizations = organizationSlugs.length
                        ? await tx
                              .select({
                                  id: organization.id,
                                  slugId: organization.slugId,
                              })
                              .from(organization)
                              .where(
                                  inArray(
                                      organization.slugId,
                                      organizationSlugs,
                                  ),
                              )
                        : [];
                    const organizationIds = new Map(
                        organizations.map(({ id, slugId }) => [slugId, id]),
                    );
                    // Grandfather an active credit on an organization that has
                    // since unlisted. It cannot be newly added or given another role.
                    const { rows, variants, state } = await readCredits({
                        tx,
                        projectId,
                        ...presentation,
                    });
                    if (state.revision !== input.expectedRevision)
                        throw httpErrors.conflict("Project credits changed");
                    const current = new Map(
                        rows.map((row) => [row.credit.slugId, row]),
                    );
                    const newOrganizationIds = new Set<number>();
                    for (const item of input.attributions) {
                        if (item.source !== "organization") continue;
                        const id = organizationIds.get(item.organizationSlugId);
                        const prior = current.get(
                            item.attributionSlugId,
                        )?.credit;
                        if (
                            id !== undefined &&
                            (prior?.organizationId !== id ||
                                prior.role !== item.role)
                        ) {
                            newOrganizationIds.add(id);
                        }
                    }
                    if (
                        organizationIds.size !==
                            new Set(organizationSlugs).size ||
                        !(await lockListedProjectOrganizations({
                            db: tx,
                            projectId,
                            organizationIds: [...organizationIds.values()],
                            allowUnlistedOrganizationIds: [
                                ...organizationIds.values(),
                            ].filter((id) => !newOrganizationIds.has(id)),
                        }))
                    ) {
                        throw httpErrors.conflict(
                            "Credit organization is no longer available",
                        );
                    }
                    // A row version fences SERIALIZABLE snapshots even when the
                    // first competing saves both started from an empty credit set.
                    await tx
                        .update(project)
                        .set({ updatedAt: sql`${project.updatedAt}` })
                        .where(eq(project.id, projectId));
                    await resolveProjectId(scope);
                    const currentState = new Map(
                        state.attributions.map((item) => [
                            item.attributionSlugId,
                            item,
                        ]),
                    );
                    const submitted = new Set<string>();
                    const roleKeys = new Set<string>();
                    for (const item of input.attributions) {
                        if (submitted.has(item.attributionSlugId))
                            throw httpErrors.badRequest(
                                "Duplicate project credit",
                            );
                        submitted.add(item.attributionSlugId);
                        const previous = currentState.get(
                            item.attributionSlugId,
                        );
                        if (previous && item.source !== previous.source)
                            throw httpErrors.badRequest(
                                "Credit source cannot change",
                            );
                        if (item.source === "organization") {
                            const key = `${item.role}:${item.organizationSlugId}`;
                            if (roleKeys.has(key))
                                throw httpErrors.badRequest(
                                    "Duplicate organization credit",
                                );
                            roleKeys.add(key);
                        } else {
                            const languages = new Set(
                                item.localizations.map(
                                    ({ languageCode }) => languageCode,
                                ),
                            );
                            if (
                                languages.size !== item.localizations.length ||
                                languages.has(item.defaultLanguageCode)
                            )
                                throw httpErrors.badRequest(
                                    "Invalid credit localization languages",
                                );
                        }
                    }
                    const now = new Date();
                    // Release both partial unique indexes before assigning new roles and positions.
                    await tx
                        .update(credit)
                        .set({ deletedAt: now })
                        .where(
                            and(
                                eq(credit.projectId, projectId),
                                isNull(credit.deletedAt),
                            ),
                        );
                    const sortOrders = new Map<CreditInput["role"], number>();
                    const sharedExternalIds = new Set<number>();
                    const externalIds = new Set<number>();
                    for (const row of rows) {
                        if (!row.external) continue;
                        if (externalIds.has(row.external.id))
                            sharedExternalIds.add(row.external.id);
                        externalIds.add(row.external.id);
                    }
                    const contactAffiliations = externalIds.size
                        ? await tx
                              .select({ id: contact.externalOrganizationId })
                              .from(contact)
                              .where(
                                  and(
                                      inArray(contact.externalOrganizationId, [
                                          ...externalIds,
                                      ]),
                                      isNull(contact.deletedAt),
                                  ),
                              )
                        : [];
                    for (const { id } of contactAffiliations) {
                        if (id !== null) sharedExternalIds.add(id);
                    }
                    for (const item of input.attributions) {
                        const sortOrder = sortOrders.get(item.role) ?? 0;
                        sortOrders.set(item.role, sortOrder + 1);
                        const previous = current.get(item.attributionSlugId);
                        const organizationId =
                            item.source === "organization"
                                ? (organizationIds.get(
                                      item.organizationSlugId,
                                  ) ?? null)
                                : null;
                        let externalOrganizationId: number | null = null;
                        if (item.source === "external") {
                            const existing = previous?.external ?? null;
                            const existingState = currentState.get(
                                item.attributionSlugId,
                            );
                            const text = ({
                                defaultLanguageCode,
                                displayName,
                                description,
                                websiteUrl,
                                localizations,
                            }: ExternalInput) => [
                                defaultLanguageCode,
                                displayName,
                                description,
                                websiteUrl,
                                [...localizations].sort((a, b) =>
                                    a.languageCode.localeCompare(
                                        b.languageCode,
                                    ),
                                ),
                            ];
                            if (
                                existing &&
                                !item.imageChange &&
                                (!sharedExternalIds.has(existing.id) ||
                                    previous?.credit.role === item.role) &&
                                existingState?.source === "external" &&
                                JSON.stringify(text(item)) ===
                                    JSON.stringify(text(existingState))
                            ) {
                                externalOrganizationId = existing.id;
                            } else {
                                externalOrganizationId = await saveExternal({
                                    tx,
                                    projectId,
                                    input: item,
                                    existing,
                                    userId,
                                    variants: variants.filter(
                                        ({ externalOrganizationId }) =>
                                            externalOrganizationId ===
                                            existing?.id,
                                    ),
                                    shared:
                                        existing !== null &&
                                        sharedExternalIds.has(existing.id),
                                });
                            }
                        }
                        const values = {
                            role: item.role,
                            sortOrder,
                            organizationId,
                            externalOrganizationId,
                            deletedAt: null,
                        };
                        if (previous) {
                            await tx
                                .update(credit)
                                .set(values)
                                .where(eq(credit.id, previous.credit.id));
                        } else {
                            const inserted = await tx
                                .insert(credit)
                                .values({
                                    ...values,
                                    projectId,
                                    slugId: item.attributionSlugId,
                                })
                                .onConflictDoNothing()
                                .returning({ id: credit.id });
                            if (!inserted.length)
                                throw httpErrors.conflict(
                                    "Project credit identifier is unavailable",
                                );
                        }
                    }
                    await retireUnusedExternalOrganizations({
                        tx,
                        projectId,
                        now,
                        externalIds: [...externalIds],
                    });
                    return (
                        await readCredits({ tx, projectId, ...presentation })
                    ).state;
                },
            });
        },
    };
}
