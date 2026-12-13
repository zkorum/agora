import { eq, sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
    conversationContentTable,
    conversationTable,
    organizationMembershipTable,
    organizationTable,
    polisConversationConfigTable,
    projectContactTable,
    projectOrganizationOwnershipTable,
    projectTable,
    userTable,
} from "../src/shared-backend/schema.js";
import { Dto } from "../src/shared/types/dto.js";
import { createConversationEmailUpdateService } from "./conversationEmailUpdateController.js";
import { readDbFixtureSql } from "./dbFixture.js";
import { createTestPostgres } from "./testPostgres.js";

process.env.TESTCONTAINERS_RYUK_DISABLED ??= "true";

const userId = "00000000-0000-4000-8000-000000000001";
const founderId = "00000000-0000-4000-8000-000000000002";

describe("Conversation Email Update branding", () => {
    const pg = createTestPostgres();
    let db: PostgresJsDatabase;

    beforeAll(async () => {
        const { client } = await pg.start();
        db = drizzle({ client });
        await db.execute(
            sql.raw(readDbFixtureSql("conversation-email-update-review.sql")),
        );
        await db.insert(userTable).values([
            { id: userId, username: "current-username" },
            { id: founderId, username: "private-founder" },
        ]);
    }, 120_000);

    afterAll(pg.stop);

    async function addProject({
        slug,
        title,
        personalUserId,
        listed,
        legacy,
    }: {
        slug: string;
        title: string;
        personalUserId?: string;
        listed: boolean;
        legacy: boolean;
    }) {
        const [organization] = await db
            .insert(organizationTable)
            .values({
                slug,
                displayName: `Public ${slug}`,
                defaultLanguageCode: "en",
                directoryVisibility: listed ? "listed" : "unlisted",
                autoProvisionedForUserId: personalUserId,
                isFullImagePath: false,
            })
            .returning({ organizationId: organizationTable.id });
        const [project] = await db
            .insert(projectTable)
            .values({
                slug,
                title,
                directoryVisibility: legacy ? "unlisted" : "listed",
                autoProvisionedForOrganizationId: legacy
                    ? organization.organizationId
                    : null,
                conversationEmailUpdateDefaultEnabled: legacy,
            })
            .returning({ projectId: projectTable.id });
        await db
            .insert(organizationMembershipTable)
            .values({ ...organization, userId, role: "admin" });
        await db
            .insert(projectOrganizationOwnershipTable)
            .values({ ...project, ...organization });
        await db.insert(projectContactTable).values({
            ...project,
            ...organization,
            firstName: "",
            email: "updates@example.com",
        });
        return project.projectId;
    }

    async function addConversation({
        projectId,
        slugId,
        override,
    }: {
        projectId: number;
        slugId: string;
        override?: boolean;
    }) {
        const [config] = await db
            .insert(polisConversationConfigTable)
            .values({})
            .returning({ id: polisConversationConfigTable.id });
        const [conversation] = await db
            .insert(conversationTable)
            .values({
                projectId,
                slugId,
                polisConfigId: config.id,
                conversationEmailUpdateEnabledOverride: override,
            })
            .returning({ id: conversationTable.id });
        const [content] = await db
            .insert(conversationContentTable)
            .values({
                conversationId: conversation.id,
                title: "Discussion",
            })
            .returning({ id: conversationContentTable.id });
        await db
            .update(conversationTable)
            .set({ currentContentId: content.id })
            .where(eq(conversationTable.id, conversation.id));
    }

    it("keeps Vue workspace groups separate and uses project titles even for personal and promoted owners", async () => {
        const projectId = await addProject({
            slug: "town",
            title: "Town Plan",
            listed: true,
            legacy: false,
        });
        await addConversation({
            projectId,
            slugId: "disabled",
            override: false,
        });
        await addConversation({
            projectId,
            slugId: "enabled1",
            override: true,
        });
        await addConversation({
            projectId: await addProject({
                slug: "personal",
                title: "Garden",
                personalUserId: userId,
                listed: false,
                legacy: true,
            }),
            slugId: "garden01",
        });
        await addConversation({
            projectId: await addProject({
                slug: "promoted",
                title: "Park",
                personalUserId: founderId,
                listed: true,
                legacy: true,
            }),
            slugId: "park0001",
        });
        const service = createConversationEmailUpdateService({
            db,
            sendingEnabled: true,
            baseImageServiceUrl: "https://images.example.com",
            siteBaseUrl: "https://agora.example.com",
        });
        const workspace =
            Dto.conversationEmailUpdateWorkspaceOpenApiResponse.parse(
                await service.getWorkspace({
                    userId,
                    request: { context: { kind: "global" } },
                }),
            );
        expect(workspace).toMatchObject({
            success: true,
            scopes: [
                {
                    kind: "project",
                    title: "Town Plan",
                    unsubscribeScope: "project",
                    conversations: [
                        {
                            conversationSlugId: "disabled",
                            sendingEnabled: false,
                        },
                        {
                            conversationSlugId: "enabled1",
                            sendingEnabled: true,
                        },
                    ],
                },
                {
                    kind: "no_project",
                    title: "Garden",
                    unsubscribeScope: "conversation",
                    conversations: [{ conversationSlugId: "garden01" }],
                },
                {
                    kind: "no_project",
                    title: "Park",
                    unsubscribeScope: "conversation",
                    conversations: [{ conversationSlugId: "park0001" }],
                },
            ],
        });
    });
});
