import { readFile } from "node:fs/promises";
import { pushTestSchema } from "./pushTestSchema.js";
import { and, eq, isNull, sql } from "drizzle-orm";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Pool } from "pg";
import postgres from "postgres";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import * as schema from "../src/shared-backend/schema.js";
import {
    conversationContentTable,
    conversationDraftTable,
    conversationTable,
    organizationInvitationTable,
    organizationMembershipTable,
    organizationTable,
    polisConversationConfigTable,
    premiumFeatureEntitlementTable,
    projectContactTable,
    projectContentTable,
    projectDocumentTable,
    projectOrganizationAttributionTable,
    projectOrganizationOwnershipTable,
    projectOwnershipInvitationTable,
    projectTable,
    userTable,
} from "../src/shared-backend/schema.js";
import { Dto, type UpdateProjectRequest } from "../src/shared/types/dto.js";
import { createConversationDraftService } from "../src/service/conversationDraft.js";
import {
    confirmWorkspaceDeletion,
    readWorkspaceDeletion,
} from "../src/service/workspaceDeletion.js";
import {
    getAdminNoProjectEmailUpdates,
    updateAdminNoProjectEmailUpdates,
} from "../src/service/administrator/organizationEmailUpdates.js";
import {
    createProject,
    getProjectDetails,
    updateProject,
} from "../src/service/administrator/project.js";
import {
    getOrCreateDefaultProjectForOrganization,
    hasProjectCapability,
    lockConversationCreateTarget,
    resolveConversationCreateTargetResult,
} from "../src/service/projectAccess.js";
import { getGovernanceConstraint } from "../src/service/organizationIntegrity.js";
import { createOrganizationDeletion } from "../src/service/organizationDeletion.js";
import { lockListedProjectOrganizations } from "../src/service/projectOwnership.js";
import { accessProjectDocument } from "../src/service/projectDocument.js";
import { waitForBlockedQueries } from "./waitForBlockedQueries.js";

vi.mock("../src/app.js", () => ({
    config: {},
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../src/service/s3.js", () => ({
    generatePresignedUrl: vi.fn(),
    uploadToS3: vi.fn(),
    deleteFromS3: vi.fn(),
}));

process.env.TESTCONTAINERS_RYUK_DISABLED ??= "true";
const OWNER = "00000000-0000-4000-8000-000000000001";
const OTHER_OWNER = "00000000-0000-4000-8000-000000000002";
const NOW = new Date("2026-10-29T12:00:00Z");

function hasOwnerConstraint(error: unknown): boolean {
    return getGovernanceConstraint(error) === "project_active_owner_required";
}

function first<T>(rows: T[]): T {
    const row = rows.at(0);
    if (row === undefined) throw new Error("Missing fixture row");
    return row;
}

function createBarrier() {
    let resolve: () => void = () => undefined;
    const promise = new Promise<void>((complete) => {
        resolve = complete;
    });
    return { promise, resolve };
}

describe("project and organization deletion", () => {
    const databaseName = "agora_test";
    let container: StartedTestContainer | undefined;
    let client: postgres.Sql | undefined;
    let db: PostgresJsDatabase;
    let organizationId: number;
    let otherOrganizationId: number;
    let projectId: number;
    let conversationId: number;

    beforeAll(async () => {
        container = await new GenericContainer("postgres:16-alpine")
            .withEnvironment({
                POSTGRES_USER: "postgres",
                POSTGRES_PASSWORD: "postgres",
                POSTGRES_DB: databaseName,
            })
            .withExposedPorts(5432)
            .start();
        const connection = {
            host: container.getHost(),
            port: container.getMappedPort(5432),
            user: "postgres",
            password: "postgres",
            database: databaseName,
        };
        client = postgres({ ...connection, max: 8, onnotice: () => undefined });
        db = drizzle({ client });
        // Install the canonical schema and PostgreSQL-only trigger contract in
        // this disposable container, never the development/production database.
        const pool = new Pool(connection);
        try {
            await pushTestSchema(drizzlePg({ client: pool }));
        } finally {
            await pool.end();
        }
        await db.execute(
            sql.raw(
                await readFile(
                    new URL(
                        "../scripts/prepare-organization-governance.sql",
                        import.meta.url,
                    ),
                    "utf8",
                ),
            ),
        );
    }, 120_000);

    afterAll(async () => {
        await client?.end({ timeout: 5 });
        await container?.stop();
    }, 120_000);

    beforeEach(async () => {
        await db.execute(sql`TRUNCATE "user", organization, premium_feature_entitlement, organization_localization, organization_membership, organization_membership_capability, organization_membership_all_project_capability,
            project, project_content, project_content_translation, project_content_banner_localization, project_translation_target_language,
            project_organization_ownership, project_organization_attribution, project_external_organization, project_external_organization_localization, project_contact,
            project_document, project_document_file, project_document_localization, conversation, conversation_content, polis_conversation_config, conversation_translation_target_language, content_translation_work
            RESTART IDENTITY CASCADE`);
        // Required relationships must exist at commit, just as in real creation.
        await db.transaction(async (tx) => {
            await tx.insert(userTable).values([
                { id: OWNER, username: "owner" },
                { id: OTHER_OWNER, username: "other-owner" },
            ]);
            organizationId = first(
                await tx
                    .insert(organizationTable)
                    .values({
                        slug: "first-org",
                        displayName: "First",
                        defaultLanguageCode: "en",
                        directoryVisibility: "listed",
                        isFullImagePath: false,
                    })
                    .returning(),
            ).id;
            otherOrganizationId = first(
                await tx
                    .insert(organizationTable)
                    .values({
                        slug: "second-org",
                        displayName: "Second",
                        defaultLanguageCode: "en",
                        directoryVisibility: "listed",
                        isFullImagePath: false,
                    })
                    .returning(),
            ).id;
            for (const member of [
                { organizationId, userId: OWNER },
                { organizationId: otherOrganizationId, userId: OTHER_OWNER },
            ]) {
                await tx
                    .insert(organizationMembershipTable)
                    .values({ ...member, role: "admin" });
            }
            projectId = first(
                await tx
                    .insert(projectTable)
                    .values({
                        slug: "test-project",
                        title: "Test",
                        directoryVisibility: "listed",
                    })
                    .returning(),
            ).id;
            const content = first(
                await tx
                    .insert(projectContentTable)
                    .values({ projectId, title: "Test" })
                    .returning(),
            );
            await tx
                .update(projectTable)
                .set({ currentContentId: content.id })
                .where(eq(projectTable.id, projectId));
            await tx
                .insert(projectOrganizationOwnershipTable)
                .values({ projectId, organizationId });
            const config = first(
                await tx
                    .insert(polisConversationConfigTable)
                    .values({})
                    .returning(),
            );
            conversationId = first(
                await tx
                    .insert(conversationTable)
                    .values({
                        slugId: "conv1234",
                        projectId,
                        polisConfigId: config.id,
                    })
                    .returning(),
            ).id;
            const conversationContent = first(
                await tx
                    .insert(conversationContentTable)
                    .values({ conversationId, title: "Conversation" })
                    .returning(),
            );
            await tx
                .update(conversationTable)
                .set({ currentContentId: conversationContent.id })
                .where(eq(conversationTable.id, conversationId));
        });
    });

    async function addCoOwner(): Promise<void> {
        await db
            .insert(projectOrganizationOwnershipTable)
            .values({ projectId, organizationId: otherOrganizationId });
    }

    async function removeActivity() {
        await db
            .update(conversationTable)
            .set({ currentContentId: null, deletedAt: NOW, updatedAt: NOW })
            .where(eq(conversationTable.id, conversationId));
    }

    async function projectDeletionScope(userId = OWNER) {
        const project = first(
            await db
                .select()
                .from(projectTable)
                .where(eq(projectTable.id, projectId)),
        );
        return {
            db,
            userId,
            displayLanguage: "en",
            target: {
                kind: "project",
                projectSlugId: project.slugId,
            },
        } satisfies Parameters<typeof readWorkspaceDeletion>[0];
    }

    function draftService() {
        return createConversationDraftService({
            db,
            createConversation: async () => {
                throw new Error("Unexpected publication");
            },
        });
    }

    async function reviewProject(userId = OWNER) {
        const scope = await projectDeletionScope(userId);
        const review = await readWorkspaceDeletion(scope);
        if (review.kind !== "project")
            throw new Error("Expected a deletable project");
        return (database = db) =>
            confirmWorkspaceDeletion({
                ...scope,
                db: database,
                reviewToken: review.reviewToken,
                discard: draftService().discard,
            });
    }

    async function removeEmptyProject(userId = OWNER) {
        await removeActivity();
        const confirm = await reviewProject(userId);
        await confirm();
    }

    async function reviewOrganization() {
        const organization = first(
            await db
                .select()
                .from(organizationTable)
                .where(eq(organizationTable.id, organizationId)),
        );
        const deletion = createOrganizationDeletion({
            db,
            signingKey: "01".repeat(32),
        });
        const scope = {
            userId: OWNER,
            organizationSlugId: organization.slugId,
        };
        const review = await deletion.review(scope);
        if (review.kind !== "ready")
            throw new Error("Expected no owned project");
        return () =>
            deletion.confirm({ ...scope, reviewProof: review.reviewProof });
    }

    // Exercise the database's last-owner constraint independently of the
    // stricter API rule that refuses even co-owned projects.
    function retireOwner(id: number) {
        return db
            .update(organizationTable)
            .set({ deletedAt: NOW })
            .where(eq(organizationTable.id, id));
    }

    async function activeOwners(): Promise<number[]> {
        const owners = await db
            .select({ id: organizationTable.id })
            .from(projectOrganizationOwnershipTable)
            .innerJoin(
                organizationTable,
                eq(
                    organizationTable.id,
                    projectOrganizationOwnershipTable.organizationId,
                ),
            )
            .where(
                and(
                    eq(projectOrganizationOwnershipTable.projectId, projectId),
                    isNull(projectOrganizationOwnershipTable.deletedAt),
                    isNull(organizationTable.deletedAt),
                ),
            );
        return owners.map((owner) => owner.id);
    }

    async function projectRequest(ownerOrganizationSlugs: string[]) {
        const { project } = await getProjectDetails({
            db,
            userId: OWNER,
            projectSlug: "test-project",
        });
        if (!project) throw new Error("Missing project");
        return Dto.updateProjectRequest.parse({
            expectedRevision: project.editRevision,
            currentProjectSlug: "test-project",
            projectSlug: "test-project",
            projectTitle: "Test",
            ownerOrganizationSlugs,
        });
    }

    it("requires separate deletion of open and closed activities and a fresh review after closing", async () => {
        const project = await projectDeletionScope();
        const activity = {
            ...project,
            target: {
                ...project.target,
                kind: "conversation",
                conversationSlugId: "conv1234",
            },
        } satisfies Parameters<typeof readWorkspaceDeletion>[0];
        const reviewActivity = async (isClosed: boolean) => {
            await expect(readWorkspaceDeletion(project)).resolves.toEqual({
                kind: "blocked",
            });
            const review = await readWorkspaceDeletion(activity);
            if (review.kind !== "conversation")
                throw new Error("Expected a published activity");
            expect(review.isClosed).toBe(isClosed);
            return () =>
                confirmWorkspaceDeletion({
                    ...activity,
                    reviewToken: review.reviewToken,
                    discard: draftService().discard,
                });
        };
        const confirmOpen = await reviewActivity(false);
        await db
            .update(conversationTable)
            .set({ isClosed: true })
            .where(eq(conversationTable.id, conversationId));
        await expect(confirmOpen()).rejects.toMatchObject({ statusCode: 409 });
        const confirmClosed = await reviewActivity(true);
        await confirmClosed();
        await expect(readWorkspaceDeletion(project)).resolves.toMatchObject({
            kind: "project",
        });
    });

    it("discards remaining drafts with the project only after reviewing their latest revisions", async () => {
        await removeActivity();
        const drafts = draftService();
        const create = () =>
            drafts.createWithBookmark({
                userId: OWNER,
                request: {
                    projectSlug: "test-project",
                    conversationType: "polis",
                },
            });
        const { draft } = await create();
        await create();
        const confirm = await reviewProject();
        await db
            .update(conversationDraftTable)
            .set({ revision: draft.revision + 1 })
            .where(eq(conversationDraftTable.id, draft.id));
        await expect(confirm()).rejects.toMatchObject({ statusCode: 409 });
        const remaining = () =>
            db
                .select()
                .from(conversationDraftTable)
                .where(isNull(conversationDraftTable.deletedAt));
        await expect(remaining()).resolves.toHaveLength(2);
        const confirmLatest = await reviewProject();
        await confirmLatest();
        await expect(remaining()).resolves.toHaveLength(0);
        expect(
            first(await db.select().from(projectTable)).deletedAt,
        ).not.toBeNull();
    });

    it("hides an empty project's documents while retaining its owned history", async () => {
        const document = first(
            await db
                .insert(projectDocumentTable)
                .values({
                    projectId,
                    defaultLanguageCode: "en",
                    createdByUsername: "owner",
                    publishedAt: NOW,
                })
                .returning(),
        );
        await removeEmptyProject();
        const project = first(await db.select().from(projectTable));
        expect(project.deletedAt).not.toBeNull();
        expect(project.currentContentId).not.toBeNull();
        expect(
            first(await db.select().from(conversationTable)).currentContentId,
        ).toBeNull();
        await expect(
            db.select().from(projectContentTable),
        ).resolves.toHaveLength(1);
        await expect(
            db.select().from(conversationContentTable),
        ).resolves.toHaveLength(1);
        await expect(
            hasProjectCapability({
                db,
                userId: OWNER,
                projectId,
                capability: "conversation_edit",
            }),
        ).resolves.toBe(false);
        await expect(
            accessProjectDocument({
                db,
                authorization: { type: "public" },
                request: {
                    projectSlug: "test-project",
                    documentId: document.publicId,
                    audience: "participant",
                    languageCode: "en",
                    mode: "download",
                },
            }),
        ).rejects.toThrow("Project document not found");
    });

    it("closes direct and leased email offers only for the deleted project", async () => {
        await getOrCreateDefaultProjectForOrganization({ db, organizationId });
        const grants = await db
            .select()
            .from(projectOrganizationOwnershipTable);
        const expiresAt = new Date(Date.now() + 86_400_000);
        const recipientEmail = "recipient@example.org";
        const deliveryLeaseToken = "7b8bd647-7ec5-47a0-8083-8117faba879e";
        for (const grant of grants) {
            await db.insert(projectOwnershipInvitationTable).values({
                projectId: grant.projectId,
                invitingOrganizationId: organizationId,
                targetOrganizationId: otherOrganizationId,
                expiresAt,
            });
            await db.insert(organizationInvitationTable).values({
                organizationId,
                invitingOwnershipId: grant.id,
                recipientEmail,
                deliveryLeaseToken,
                expiresAt,
            });
        }

        await removeEmptyProject();
        const direct = await db.select().from(projectOwnershipInvitationTable);
        const email = await db.select().from(organizationInvitationTable);
        const deletedGrant = first(
            grants.filter((row) => row.projectId === projectId),
        );
        expect(direct.find((row) => row.projectId === projectId)?.status).toBe(
            "revoked",
        );
        expect(direct.find((row) => row.projectId !== projectId)?.status).toBe(
            "pending",
        );
        expect(
            email.find((row) => row.invitingOwnershipId === deletedGrant.id),
        ).toMatchObject({
            status: "revoked",
            recipientEmail: null,
            nextDeliveryAt: null,
            deliveryLeaseToken: null,
        });
        expect(
            email.find((row) => row.invitingOwnershipId !== deletedGrant.id),
        ).toMatchObject({
            status: "pending",
            recipientEmail,
            deliveryLeaseToken,
        });
    });

    it("does not reset the deletion time on repeated deletion", async () => {
        await removeActivity();
        const confirm = await reviewProject();
        await confirm();
        const deletedAt = first(await db.select().from(projectTable)).deletedAt;
        await expect(confirm()).rejects.toMatchObject({ statusCode: 409 });
        expect(first(await db.select().from(projectTable)).deletedAt).toEqual(
            deletedAt,
        );
    });

    it("rolls back draft and project deletion together without restoring a deleted activity", async () => {
        await removeActivity();
        const { draft } = await draftService().createWithBookmark({
            userId: OWNER,
            request: {
                projectSlug: "test-project",
                conversationType: "gathering",
            },
        });
        const confirm = await reviewProject();
        await expect(
            db.transaction(async (tx) => {
                await confirm(tx);
                throw new Error("Roll back deletion");
            }),
        ).rejects.toThrow("Roll back deletion");
        expect(
            first(await db.select().from(conversationDraftTable)),
        ).toMatchObject({
            id: draft.id,
            revision: draft.revision,
            deletedAt: null,
        });
        expect(
            first(await db.select().from(projectTable)).deletedAt,
        ).toBeNull();
        expect(
            first(await db.select().from(conversationTable)).currentContentId,
        ).toBeNull();
    });

    it("does not alter an already deleted conversation's timestamp during parent deletion", async () => {
        await removeEmptyProject();
        expect(first(await db.select().from(conversationTable))).toMatchObject({
            deletedAt: NOW,
            updatedAt: NOW,
        });
    });

    it("provisions a new default without restoring the deleted project's conversations or content", async () => {
        await db
            .update(projectTable)
            .set({ autoProvisionedForOrganizationId: organizationId });
        const original = first(await db.select().from(projectTable));
        await removeEmptyProject();
        const replacement = await getOrCreateDefaultProjectForOrganization({
            db,
            organizationId,
        });
        expect(replacement.projectId).not.toBe(projectId);
        const historical = first(
            await db
                .select()
                .from(projectTable)
                .where(eq(projectTable.id, projectId)),
        );
        expect(historical.deletedAt).not.toBeNull();
        expect(historical.currentContentId).toBe(original.currentContentId);
        expect(
            first(await db.select().from(conversationTable)).currentContentId,
        ).toBeNull();
        expect(first(await db.select().from(conversationTable)).projectId).toBe(
            projectId,
        );
        await expect(
            db.select().from(projectContentTable),
        ).resolves.toHaveLength(2);
    });

    it("waits for an authorized creation and refuses to cascade into the committed child", async () => {
        await removeActivity();
        const confirm = await reviewProject();
        const locked = createBarrier();
        const release = createBarrier();
        const creation = db.transaction(async (tx) => {
            expect(
                await lockConversationCreateTarget({
                    db: tx,
                    userId: OWNER,
                    target: { projectId, organizationId },
                }),
            ).toBe(true);
            locked.resolve();
            await release.promise;
            const config = first(
                await tx
                    .insert(polisConversationConfigTable)
                    .values({})
                    .returning(),
            );
            const conversation = first(
                await tx
                    .insert(conversationTable)
                    .values({
                        slugId: "conv5678",
                        projectId,
                        polisConfigId: config.id,
                    })
                    .returning(),
            );
            const content = first(
                await tx
                    .insert(conversationContentTable)
                    .values({
                        conversationId: conversation.id,
                        title: "Late creation",
                    })
                    .returning(),
            );
            await tx
                .update(conversationTable)
                .set({ currentContentId: content.id })
                .where(eq(conversationTable.id, conversation.id));
        });
        await locked.promise;
        const deletion = expect(confirm()).rejects.toMatchObject({
            statusCode: 409,
        });
        try {
            await waitForBlockedQueries({ db, databaseName });
        } finally {
            release.resolve();
        }
        await Promise.all([creation, deletion]);
        const conversations = await db.select().from(conversationTable);
        expect(conversations).toHaveLength(2);
        expect(
            conversations.find((row) => row.slugId === "conv5678")
                ?.currentContentId,
        ).toBeTypeOf("number");
        expect(
            first(await db.select().from(projectTable)).deletedAt,
        ).toBeNull();
    });

    it("rejects organization deletion with a solely owned project atomically", async () => {
        await expect(retireOwner(organizationId)).rejects.toSatisfy(
            hasOwnerConstraint,
        );
        expect(
            first(
                await db
                    .select()
                    .from(organizationTable)
                    .where(eq(organizationTable.id, organizationId)),
            ).deletedAt,
        ).toBeNull();
        expect(await activeOwners()).toEqual([organizationId]);
    });

    it("does not exempt auto-provisioned projects from the transfer requirement", async () => {
        await db
            .update(projectTable)
            .set({ autoProvisionedForOrganizationId: organizationId });
        await expect(retireOwner(organizationId)).rejects.toSatisfy(
            hasOwnerConstraint,
        );
    });

    it("blocks Svelte deletion when the organization becomes a co-owner after review", async () => {
        const organization = first(
            await db
                .select({ slugId: organizationTable.slugId })
                .from(organizationTable)
                .where(eq(organizationTable.id, otherOrganizationId)),
        );
        const deletion = createOrganizationDeletion({
            db,
            signingKey: "01".repeat(32),
        });
        const scope = {
            userId: OTHER_OWNER,
            organizationSlugId: organization.slugId,
        };
        const review = await deletion.review(scope);
        if (review.kind !== "ready")
            throw new Error("Expected an eligible organization");
        await addCoOwner();
        const confirmation = { ...scope, reviewProof: review.reviewProof };
        await expect(deletion.confirm(confirmation)).resolves.toEqual({
            kind: "blocked",
            projectCount: 1,
        });
        await expect(deletion.outcome(confirmation)).resolves.toEqual({
            kind: "unconfirmed",
        });
        expect(
            (await activeOwners()).sort((left, right) => left - right),
        ).toEqual([organizationId, otherOrganizationId]);
    });

    it.each(["deleted organization", "removed ownership"])(
        "does not count a %s as a surviving owner",
        async (state) => {
            await addCoOwner();
            if (state === "deleted organization")
                await db
                    .update(organizationTable)
                    .set({ deletedAt: NOW })
                    .where(eq(organizationTable.id, otherOrganizationId));
            else
                await db
                    .update(projectOrganizationOwnershipTable)
                    .set({ deletedAt: NOW })
                    .where(
                        eq(
                            projectOrganizationOwnershipTable.organizationId,
                            otherOrganizationId,
                        ),
                    );
            await expect(retireOwner(organizationId)).rejects.toSatisfy(
                hasOwnerConstraint,
            );
        },
    );

    it("preserves a transferred project and surviving access while removing organization relationships", async () => {
        await addCoOwner();
        await db
            .update(projectOrganizationOwnershipTable)
            .set({ deletedAt: NOW })
            .where(
                eq(
                    projectOrganizationOwnershipTable.organizationId,
                    organizationId,
                ),
            );
        await db.insert(projectOrganizationAttributionTable).values({
            projectId,
            organizationId,
            role: "project_owner",
            sortOrder: 0,
        });
        await db.insert(projectContactTable).values({
            projectId,
            organizationId,
            firstName: "Contact",
            email: "contact@example.com",
        });
        const confirm = await reviewOrganization();
        await expect(confirm()).resolves.toEqual({ kind: "deleted" });
        expect(
            first(await db.select().from(projectTable)).deletedAt,
        ).toBeNull();
        expect(
            first(await db.select().from(conversationTable)).currentContentId,
        ).not.toBeNull();
        expect(await activeOwners()).toEqual([otherOrganizationId]);
        expect(
            first(await db.select().from(projectOrganizationAttributionTable))
                .deletedAt,
        ).not.toBeNull();
        expect(
            first(await db.select().from(projectContactTable)).organizationId,
        ).toBeNull();
        await expect(
            hasProjectCapability({
                db,
                userId: OWNER,
                projectId,
                capability: "conversation_edit",
            }),
        ).resolves.toBe(false);
        await expect(
            hasProjectCapability({
                db,
                userId: OTHER_OWNER,
                projectId,
                capability: "conversation_edit",
            }),
        ).resolves.toBe(true);
    });

    it("allows deleting an organization once its remaining projects have been deleted", async () => {
        await removeEmptyProject();
        const confirm = await reviewOrganization();
        await expect(confirm()).resolves.toEqual({ kind: "deleted" });
        expect(
            first(await db.select().from(projectOrganizationOwnershipTable))
                .deletedAt,
        ).toBeNull();
        expect(
            first(
                await db
                    .select()
                    .from(organizationTable)
                    .where(eq(organizationTable.id, organizationId)),
            ).deletedAt,
        ).not.toBeNull();
    });

    it("rejects unversioned edits and stale edits that would silently remove a new co-owner", async () => {
        const data = await projectRequest(["first-org"]);
        const edit = { db, userId: OWNER, googleCloudCredentials: undefined };
        const conflict = { success: false, reason: "project_conflict" };
        expect(
            await updateProject({
                ...edit,
                data: { ...data, expectedRevision: undefined },
            }),
        ).toEqual(conflict);
        await addCoOwner();
        expect(await updateProject({ ...edit, data })).toEqual(conflict);
        expect(new Set(await activeOwners())).toEqual(
            new Set([organizationId, otherOrganizationId]),
        );
    });

    it("preserves an independently saved Email Updates default on a project title edit", async () => {
        await db.insert(projectContactTable).values({
            projectId,
            email: "contact@example.org",
        });
        const data = await projectRequest(["first-org"]);
        await db
            .update(projectTable)
            .set({ conversationEmailUpdateDefaultEnabled: true })
            .where(eq(projectTable.id, projectId));
        const result = await updateProject({
            db,
            userId: OWNER,
            googleCloudCredentials: undefined,
            data: { ...data, projectTitle: "New title" },
        });
        expect(result.success).toBe(true);
        expect(first(await db.select().from(projectTable))).toMatchObject({
            title: "New title",
            conversationEmailUpdateDefaultEnabled: true,
        });
    });

    it("clears an older project body even when its plain text was never stored", async () => {
        await db
            .update(projectContentTable)
            .set({ body: "<p>Original description</p>", bodyPlainText: null })
            .where(eq(projectContentTable.projectId, projectId));
        const result = await updateProject({
            db,
            userId: OWNER,
            googleCloudCredentials: undefined,
            data: { ...(await projectRequest(["first-org"])), body: null },
        });
        expect(result.success).toBe(true);
        expect(
            first(await db.select().from(projectContentTable)),
        ).toMatchObject({
            body: null,
            bodyPlainText: "",
        });
    });

    it("rejects new manual targets even when translated text is supplied", async () => {
        const scope = { db, userId: OWNER, googleCloudCredentials: undefined };
        const languageSettings = {
            dynamicTranslationEnabled: false,
            targetLanguageCodes: ["fr"],
        } satisfies NonNullable<UpdateProjectRequest["languageSettings"]>;
        const contentLocalizations = [
            {
                languageCode: "fr",
                projectTitle: "Ville",
                bannerIsFullPath: false,
            },
        ] satisfies UpdateProjectRequest["contentLocalizations"];
        await expect(
            createProject({
                ...scope,
                data: Dto.createProjectRequest.parse({
                    projectSlug: "new-project",
                    projectTitle: "City",
                    ownerOrganizationSlugs: ["first-org"],
                    languageSettings,
                    contentLocalizations,
                }),
            }),
        ).rejects.toMatchObject({ statusCode: 400 });
        await expect(
            updateProject({
                ...scope,
                data: {
                    ...(await projectRequest(["first-org"])),
                    languageSettings,
                    contentLocalizations,
                },
            }),
        ).rejects.toMatchObject({ statusCode: 400 });
    });

    it("settles manual translations without taking over a running worker's lease", async () => {
        await db.insert(schema.projectTranslationTargetLanguageTable).values([
            { projectId, languageCode: "de" },
            { projectId, languageCode: "fr" },
        ]);
        const work = schema.contentTranslationWorkTable;
        const projectContentId = first(
            await db.select().from(projectContentTable),
        ).id;
        const source = { sourceKind: "project", projectContentId } as const;
        const leaseToken = "00000000-0000-4000-8000-000000000001";
        await db.insert(work).values([
            { ...source, displayLanguageCode: "fr", status: "failed" },
            {
                ...source,
                displayLanguageCode: "de",
                status: "running",
                leaseToken,
                leaseOwner: "worker",
                leaseExpiresAt: new Date(Date.now() + 60_000),
            },
        ]);
        const result = await updateProject({
            db,
            userId: OWNER,
            googleCloudCredentials: undefined,
            data: {
                ...(await projectRequest(["first-org"])),
                languageSettings: {
                    dynamicTranslationEnabled: false,
                    targetLanguageCodes: ["de", "fr"],
                },
                contentLocalizations: [
                    {
                        languageCode: "de",
                        projectTitle: "Stadt",
                        bannerIsFullPath: false,
                    },
                    {
                        languageCode: "fr",
                        projectTitle: "Ville",
                        bannerIsFullPath: false,
                    },
                ],
            },
        });
        expect(result.success).toBe(true);
        expect(await db.select().from(work).orderBy(work.id)).toMatchObject([
            { displayLanguageCode: "fr", status: "completed" },
            { displayLanguageCode: "de", status: "running", leaseToken },
        ]);
    });

    it("keeps hidden text and artwork when a language returns, but allows removing visible variants", async () => {
        await db.insert(schema.projectTranslationTargetLanguageTable).values({
            projectId,
            languageCode: "fr",
        });
        const french = {
            languageCode: "fr",
            projectTitle: "Consultation",
            bannerPath: "https://example.org/fr.png",
            bannerIsFullPath: true,
        } satisfies NonNullable<
            UpdateProjectRequest["contentLocalizations"]
        >[number];
        const save = async ({
            targetLanguageCodes,
            contentLocalizations,
        }: {
            targetLanguageCodes: "fr"[];
            contentLocalizations: (typeof french)[];
        }) => {
            const result = await updateProject({
                db,
                userId: OWNER,
                googleCloudCredentials: undefined,
                data: {
                    ...(await projectRequest(["first-org"])),
                    languageSettings: {
                        targetLanguageCodes,
                        dynamicTranslationEnabled: true,
                    },
                    contentLocalizations,
                },
            });
            expect(result.success).toBe(true);
            const { project } = await getProjectDetails({
                db,
                userId: OWNER,
                projectSlug: "test-project",
            });
            return project?.contentLocalizations;
        };
        await save({
            targetLanguageCodes: ["fr"],
            contentLocalizations: [
                { ...french, projectTitle: "Premier titre" },
            ],
        });
        expect(
            await save({
                targetLanguageCodes: ["fr"],
                contentLocalizations: [french],
            }),
        ).toEqual([french]);
        expect(
            await save({ targetLanguageCodes: [], contentLocalizations: [] }),
        ).toEqual([]);
        expect(
            await save({
                targetLanguageCodes: ["fr"],
                contentLocalizations: [],
            }),
        ).toEqual([french]);
        expect(
            await save({
                targetLanguageCodes: ["fr"],
                contentLocalizations: [],
            }),
        ).toEqual([]);
    });

    it("allows transfer through the project update service before organization deletion", async () => {
        const grant = first(
            await db.select().from(projectOrganizationOwnershipTable),
        );
        const address = "recipient@example.org";
        const invitation = {
            organizationId,
            recipientEmail: address,
            expiresAt: new Date(Date.now() + 86_400_000),
        };
        await db.insert(organizationInvitationTable).values([
            { ...invitation, invitingOwnershipId: grant.id },
            { ...invitation, role: "manager" },
        ]);
        const result = await updateProject({
            db,
            userId: OWNER,
            data: await projectRequest(["second-org"]),
            googleCloudCredentials: undefined,
        });
        expect(result.success).toBe(true);
        const offers = await db.select().from(organizationInvitationTable);
        expect(
            offers.find((row) => row.invitingOwnershipId === grant.id),
        ).toMatchObject({
            status: "revoked",
            recipientEmail: null,
            nextDeliveryAt: null,
        });
        expect(offers.find((row) => row.role === "manager")).toMatchObject({
            status: "pending",
            recipientEmail: address,
        });
        const confirm = await reviewOrganization();
        await expect(confirm()).resolves.toEqual({ kind: "deleted" });
        expect(await activeOwners()).toEqual([otherOrganizationId]);
    });

    it("cannot update or create a project owned by a deleted organization", async () => {
        await db
            .update(organizationTable)
            .set({ deletedAt: NOW })
            .where(eq(organizationTable.id, otherOrganizationId));
        const update = await updateProject({
            db,
            userId: OWNER,
            data: await projectRequest(["second-org"]),
            googleCloudCredentials: undefined,
        });
        expect(update).toMatchObject({
            success: false,
            reason: "unknown_organization_slug",
        });
        const create = await createProject({
            db,
            userId: OWNER,
            data: Dto.createProjectRequest.parse({
                projectSlug: "new-project",
                projectTitle: "New",
                ownerOrganizationSlugs: ["second-org"],
            }),
            googleCloudCredentials: undefined,
        });
        expect(create).toMatchObject({
            success: false,
            reason: "unknown_organization_slug",
        });
        expect(await activeOwners()).toEqual([organizationId]);
    });

    it("does not let project updates mutate a deleted project", async () => {
        const data = await projectRequest(["second-org"]);
        await removeEmptyProject();
        await expect(
            updateProject({
                db,
                userId: OWNER,
                data,
                googleCloudCredentials: undefined,
            }),
        ).resolves.toEqual({ success: false, reason: "project_not_found" });
    });

    it("rechecks creation targets after project or organization deletion", async () => {
        const target = { projectId, organizationId };
        await expect(
            db.transaction((tx) =>
                lockConversationCreateTarget({ db: tx, userId: OWNER, target }),
            ),
        ).resolves.toBe(true);
        await addCoOwner();
        await db
            .update(projectOrganizationOwnershipTable)
            .set({ deletedAt: NOW })
            .where(
                eq(
                    projectOrganizationOwnershipTable.organizationId,
                    organizationId,
                ),
            );
        const confirm = await reviewOrganization();
        await expect(confirm()).resolves.toEqual({ kind: "deleted" });
        await expect(
            db.transaction((tx) =>
                lockConversationCreateTarget({ db: tx, userId: OWNER, target }),
            ),
        ).resolves.toBe(false);
        const survivingTarget = {
            projectId,
            organizationId: otherOrganizationId,
        };
        await expect(
            db.transaction((tx) =>
                lockConversationCreateTarget({
                    db: tx,
                    userId: OTHER_OWNER,
                    target: survivingTarget,
                }),
            ),
        ).resolves.toBe(true);
        await removeEmptyProject(OTHER_OWNER);
        await expect(
            db.transaction((tx) =>
                lockConversationCreateTarget({
                    db: tx,
                    userId: OTHER_OWNER,
                    target: survivingTarget,
                }),
            ),
        ).resolves.toBe(false);
    });

    it("does not hold organization locks while waiting for the creating user's lifecycle lock", async () => {
        const locked = createBarrier();
        const probe = createBarrier();
        const lifecycle = db.transaction(async (tx) => {
            await tx
                .select({ id: userTable.id })
                .from(userTable)
                .where(eq(userTable.id, OWNER))
                .for("no key update");
            locked.resolve();
            await probe.promise;
            await tx.execute(sql`SET LOCAL lock_timeout = '500ms'`);
            await tx
                .select({ id: organizationTable.id })
                .from(organizationTable)
                .where(eq(organizationTable.id, organizationId))
                .for("update");
        });
        await locked.promise;
        const creation = db.transaction(
            async (tx) =>
                await lockConversationCreateTarget({
                    db: tx,
                    userId: OWNER,
                    target: { projectId, organizationId },
                }),
        );
        const results = Promise.allSettled([lifecycle, creation]);
        try {
            await waitForBlockedQueries({ db, databaseName });
        } finally {
            probe.resolve();
        }
        const outcomes = await results;
        expect(outcomes.at(0)?.status).toBe("fulfilled");
        expect(outcomes.at(1)).toEqual({ status: "fulfilled", value: true });
    });

    it("serializes same-author creations before their seed-statement counter writes", async () => {
        const locked = createBarrier();
        const release = createBarrier();
        const firstCreation = db.transaction(async (tx) => {
            expect(
                await lockConversationCreateTarget({
                    db: tx,
                    userId: OWNER,
                    target: { projectId, organizationId },
                }),
            ).toBe(true);
            locked.resolve();
            await release.promise;
            await tx
                .update(userTable)
                .set({
                    totalOpinionCount: sql`${userTable.totalOpinionCount} + 1`,
                })
                .where(eq(userTable.id, OWNER));
        });
        await locked.promise;
        const secondCreation = db.transaction(async (tx) => {
            expect(
                await lockConversationCreateTarget({
                    db: tx,
                    userId: OWNER,
                    target: { projectId, organizationId },
                }),
            ).toBe(true);
            await tx
                .update(userTable)
                .set({
                    totalOpinionCount: sql`${userTable.totalOpinionCount} + 1`,
                })
                .where(eq(userTable.id, OWNER));
        });
        const completion = Promise.all([firstCreation, secondCreation]);
        try {
            await waitForBlockedQueries({ db, databaseName });
        } finally {
            release.resolve();
        }
        await completion;
        expect(
            first(
                await db
                    .select()
                    .from(userTable)
                    .where(eq(userTable.id, OWNER)),
            ).totalOpinionCount,
        ).toBe(2);
    });

    it("rejects a resolved creation target after its author account is deleted", async () => {
        await db
            .insert(organizationMembershipTable)
            .values({ userId: OTHER_OWNER, organizationId, role: "admin" });
        await db
            .update(userTable)
            .set({ isDeleted: true })
            .where(eq(userTable.id, OWNER));
        await expect(
            db.transaction((tx) =>
                lockConversationCreateTarget({
                    db: tx,
                    userId: OWNER,
                    target: { projectId, organizationId },
                }),
            ),
        ).resolves.toBe(false);
    });

    it.each([
        "removed membership",
        "demoted role",
        "removed ownership",
    ] as const)(
        "rejects new authorization after %s without reauthorizing an already resolved target",
        async (state) => {
            // Revocation fixtures must themselves retain an active admin and owner.
            await db
                .insert(organizationMembershipTable)
                .values({ userId: OTHER_OWNER, organizationId, role: "admin" });
            await addCoOwner();
            const request = {
                db,
                userId: OWNER,
                postAsOrganizationSlug: "first-org",
                projectSlug: "test-project",
                autoProvisionedDefaultLanguage: "en",
            } satisfies Parameters<
                typeof resolveConversationCreateTargetResult
            >[0];
            const authorized =
                await resolveConversationCreateTargetResult(request);
            expect(authorized).toEqual({
                success: true,
                target: { projectId, organizationId },
            });
            if (!authorized.success)
                throw new Error("Missing authorized fixture target");
            if (state === "removed membership")
                await db
                    .update(organizationMembershipTable)
                    .set({ deletedAt: NOW })
                    .where(
                        and(
                            eq(
                                organizationMembershipTable.organizationId,
                                organizationId,
                            ),
                            eq(organizationMembershipTable.userId, OWNER),
                        ),
                    );
            if (state === "demoted role") {
                await db
                    .update(organizationMembershipTable)
                    .set({ role: "moderator" })
                    .where(
                        and(
                            eq(
                                organizationMembershipTable.organizationId,
                                organizationId,
                            ),
                            eq(organizationMembershipTable.userId, OWNER),
                        ),
                    );
            }
            if (state === "removed ownership")
                await db
                    .update(projectOrganizationOwnershipTable)
                    .set({ deletedAt: NOW })
                    .where(
                        eq(
                            projectOrganizationOwnershipTable.organizationId,
                            organizationId,
                        ),
                    );
            await expect(
                resolveConversationCreateTargetResult(request),
            ).resolves.toEqual({
                success: false,
                reason:
                    state === "demoted role"
                        ? "missing_conversation_create_capability"
                        : "organization_not_available",
            });
            await expect(
                db.transaction(
                    async (tx) =>
                        await lockConversationCreateTarget({
                            db: tx,
                            userId: OWNER,
                            target: authorized.target,
                        }),
                ),
            ).resolves.toBe(true);
        },
    );

    it("prevents concurrent owner removal and organization deletion from orphaning a project", async () => {
        await addCoOwner();
        const locked = createBarrier();
        const release = createBarrier();
        const blocker = db.transaction(async (tx) => {
            await tx
                .select({ id: organizationTable.id })
                .from(organizationTable)
                .where(eq(organizationTable.id, organizationId))
                .for("update");
            locked.resolve();
            await release.promise;
        });
        await locked.promise;
        const changes = Promise.allSettled([
            updateProject({
                db,
                userId: OWNER,
                data: await projectRequest(["first-org"]),
                googleCloudCredentials: undefined,
            }),
            retireOwner(organizationId),
        ]);
        try {
            await waitForBlockedQueries({ db, databaseName, minimumCount: 2 });
        } finally {
            release.resolve();
        }
        await blocker;
        const outcomes = await changes;
        expect(
            outcomes.filter((outcome) => outcome.status === "fulfilled"),
        ).toHaveLength(1);
        expect(await activeOwners()).toHaveLength(1);
    });

    it("prevents two concurrent organization deletions from orphaning their shared project", async () => {
        await addCoOwner();
        const locked = createBarrier();
        const release = createBarrier();
        const blocker = db.transaction(async (tx) => {
            await tx
                .select({ id: organizationTable.id })
                .from(organizationTable)
                .for("update");
            locked.resolve();
            await release.promise;
        });
        await locked.promise;
        const deletions = Promise.allSettled([
            retireOwner(organizationId),
            retireOwner(otherOrganizationId),
        ]);
        try {
            await waitForBlockedQueries({ db, databaseName, minimumCount: 2 });
        } finally {
            release.resolve();
        }
        await blocker;
        const outcomes = await deletions;
        expect(
            outcomes.filter((outcome) => outcome.status === "fulfilled"),
        ).toHaveLength(1);
        expect(await activeOwners()).toHaveLength(1);
    });

    it("serializes new default-project ownership against organization deletion", async () => {
        await removeEmptyProject();
        const confirm = await reviewOrganization();
        await db
            .update(projectOrganizationOwnershipTable)
            .set({ deletedAt: NOW });
        const locked = createBarrier();
        const release = createBarrier();
        const blocker = db.transaction(async (tx) => {
            await tx
                .select({ id: organizationTable.id })
                .from(organizationTable)
                .where(eq(organizationTable.id, organizationId))
                .for("update");
            locked.resolve();
            await release.promise;
        });
        await locked.promise;
        const provisioning = getOrCreateDefaultProjectForOrganization({
            db,
            organizationId,
        });
        await waitForBlockedQueries({ db, databaseName });
        const changes = Promise.allSettled([provisioning, confirm()]);
        try {
            await waitForBlockedQueries({ db, databaseName, minimumCount: 2 });
        } finally {
            release.resolve();
        }
        await blocker;
        const results = await changes;
        expect(results.at(0)?.status).toBe("fulfilled");
        expect(results.at(1)).toMatchObject({
            status: "fulfilled",
            value: { kind: "blocked", projectCount: 1 },
        });
        const organization = first(
            await db
                .select()
                .from(organizationTable)
                .where(eq(organizationTable.id, organizationId)),
        );
        const defaults = await db
            .select()
            .from(projectTable)
            .where(
                and(
                    eq(
                        projectTable.autoProvisionedForOrganizationId,
                        organizationId,
                    ),
                    isNull(projectTable.deletedAt),
                ),
            );
        expect(organization.deletedAt).toBeNull();
        expect(defaults).toHaveLength(1);
    });

    it("rechecks default ownership after waiting for a project transfer", async () => {
        await addCoOwner();
        await db
            .update(projectTable)
            .set({
                autoProvisionedForOrganizationId: organizationId,
                legacyVueDefaultForOrganizationId: organizationId,
            })
            .where(eq(projectTable.id, projectId));
        const locked = createBarrier();
        const release = createBarrier();
        const transfer = db.transaction(async (tx) => {
            // Match real ownership mutations: organization parents precede the
            // project lock, so provisioning can wait without a lock-order cycle.
            expect(
                await lockListedProjectOrganizations({
                    db: tx,
                    projectId,
                    organizationIds: [otherOrganizationId],
                }),
            ).toBe(true);
            await tx
                .select({ id: projectTable.id })
                .from(projectTable)
                .where(eq(projectTable.id, projectId))
                .for("update");
            locked.resolve();
            await release.promise;
            await tx
                .update(projectTable)
                .set({ title: "Transferred" })
                .where(eq(projectTable.id, projectId));
            await tx
                .update(projectOrganizationOwnershipTable)
                .set({ deletedAt: NOW })
                .where(
                    eq(
                        projectOrganizationOwnershipTable.organizationId,
                        organizationId,
                    ),
                );
        });
        await locked.promise;
        const provisioning = getOrCreateDefaultProjectForOrganization({
            db,
            organizationId,
        });
        const results = Promise.allSettled([transfer, provisioning]);
        try {
            await waitForBlockedQueries({ db, databaseName });
        } finally {
            release.resolve();
        }
        const outcomes = await results;
        expect(outcomes.at(0)?.status).toBe("fulfilled");
        expect(outcomes.at(1)).toMatchObject({
            status: "rejected",
            reason: {
                statusCode: 409,
                message: "Default project ownership is unavailable",
            },
        });
    });

    it("keeps contact information through No project toggles and email-only edits", async () => {
        await db
            .update(projectTable)
            .set({
                autoProvisionedForOrganizationId: organizationId,
                legacyVueDefaultForOrganizationId: organizationId,
                conversationEmailUpdateDefaultEnabled: true,
            })
            .where(eq(projectTable.id, projectId));
        const contact = {
            projectId,
            email: "contact@example.com",
            roleLabel: "Coordinator",
            websiteUrl: "https://example.com/",
            organizationId,
        };
        await db.insert(projectContactTable).values(contact);
        const scope = { db, userId: OWNER, now: NOW };
        const organizationSlug = "first-org";
        await expect(
            updateAdminNoProjectEmailUpdates({
                ...scope,
                request: {
                    organizationSlug,
                    action: "set_default",
                    defaultEnabled: false,
                },
            }),
        ).resolves.toMatchObject({
            success: true,
            configuration: {
                defaultEnabled: false,
                canDeleteContact: true,
                contact: { email: contact.email },
            },
        });
        const email = "changed@example.com";
        await updateAdminNoProjectEmailUpdates({
            ...scope,
            request: {
                organizationSlug,
                action: "save_contact",
                contact: { email },
            },
        });
        expect(await db.select().from(projectContactTable)).toMatchObject([
            { ...contact, email, deletedAt: null },
        ]);
        await db
            .update(conversationTable)
            .set({ conversationEmailUpdateEnabledOverride: true })
            .where(eq(conversationTable.id, conversationId));
        await expect(
            updateAdminNoProjectEmailUpdates({
                ...scope,
                request: { organizationSlug, action: "delete_contact" },
            }),
        ).resolves.toEqual({ success: false, reason: "contact_in_use" });
    });

    it("does not read or change a transferred default's contact through its former organization", async () => {
        await addCoOwner();
        await db
            .update(projectTable)
            .set({
                autoProvisionedForOrganizationId: organizationId,
                legacyVueDefaultForOrganizationId: organizationId,
            })
            .where(eq(projectTable.id, projectId));
        await db.insert(projectContactTable).values({
            projectId,
            firstName: "Surviving contact",
            email: "survivor@example.com",
        });
        await db.insert(premiumFeatureEntitlementTable).values({
            organizationId,
            feature: "conversation_email_update",
            startsAt: new Date("2026-01-01"),
            createdByUserId: OWNER,
            updatedByUserId: OWNER,
        });
        const before = await getAdminNoProjectEmailUpdates({
            db,
            userId: OWNER,
            organizationSlug: "first-org",
        });
        expect(before).toMatchObject({
            success: true,
            configuration: { contact: { email: "survivor@example.com" } },
        });
        await db
            .update(projectOrganizationOwnershipTable)
            .set({ deletedAt: NOW })
            .where(
                eq(
                    projectOrganizationOwnershipTable.organizationId,
                    organizationId,
                ),
            );
        const after = await getAdminNoProjectEmailUpdates({
            db,
            userId: OWNER,
            organizationSlug: "first-org",
        });
        expect(after).toMatchObject({
            success: true,
            configuration: { contact: undefined, defaultEnabled: false },
        });
        await expect(
            updateAdminNoProjectEmailUpdates({
                db,
                userId: OWNER,
                request: {
                    organizationSlug: "first-org",
                    action: "save_contact",
                    contact: {
                        name: "Replacement",
                        email: "replacement@example.com",
                    },
                },
                now: NOW,
            }),
        ).rejects.toThrow("Default project ownership is unavailable");
        expect(first(await db.select().from(projectContactTable)).email).toBe(
            "survivor@example.com",
        );
    });
});
