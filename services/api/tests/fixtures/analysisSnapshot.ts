import { eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { ResolveOpinionDisplayContentPreferences } from "../../src/service/comment.js";
import * as schema from "../../src/shared-backend/schema.js";

export const englishPreferences: ResolveOpinionDisplayContentPreferences = () =>
    Promise.resolve({
        displayLanguage: "en",
        targetLanguage: "en",
        spokenLanguages: ["en"],
        translationAllowed: false,
    });

export async function seedOpinionGroupSpecs({
    db,
    keys,
}: {
    db: PostgresJsDatabase;
    keys: string[];
}) {
    const [family] = await db
        .insert(schema.analysisSpecTable)
        .values({ analysisFamily: "opinion_groups" })
        .returning();
    return await db
        .insert(schema.opinionGroupSpecTable)
        .values(
            keys.map(
                (key) =>
                    ({
                        analysisSpecId: family.id,
                        key,
                        version: 1,
                        reducer: "pca",
                        clusterer: "kmeans",
                        selectionPolicy: "silhouette_size_balance",
                        minClusterableParticipants: 2,
                        minVotesPerParticipant: 1,
                        maxGroupCount: 2,
                    }) satisfies typeof schema.opinionGroupSpecTable.$inferInsert,
            ),
        )
        .returning();
}

export async function seedAnalysisSnapshot({
    db,
    input,
    opinionGroupSpecId,
    conversationContentId,
    isClosed = false,
}: {
    db: PostgresJsDatabase;
    input: typeof schema.analysisInputSnapshotTable.$inferSelect;
    opinionGroupSpecId: number;
    conversationContentId: number;
    isClosed?: boolean;
}) {
    const {
        conversationId,
        dataGeneration,
        opinionCount,
        participantCount,
        voteCount,
    } = input;
    const [snapshot] = await db
        .insert(schema.analysisSnapshotTable)
        .values({
            conversationId,
            conversationContentId,
            inputSnapshotId: input.id,
            dataGeneration,
            computedAt: new Date(),
        })
        .returning();
    const [result] = await db
        .insert(schema.analysisSnapshotResultTable)
        .values({
            conversationId,
            analysisSnapshotId: snapshot.id,
            opinionGroupSpecId,
            outcome: "success",
        })
        .returning();
    const viewValues = {
        conversationId,
        conversationContentId,
        opinionGroupSpecId,
        analysisSnapshotId: snapshot.id,
        viewReason: "analysis_completed",
        isClosed,
        opinionCount,
        voteCount,
        participantCount,
        totalOpinionCount: opinionCount,
        totalVoteCount: voteCount,
        totalParticipantCount: participantCount,
        moderatedOpinionCount: 0,
        hiddenOpinionCount: 0,
        activatedAt: new Date(),
    } satisfies typeof schema.conversationViewSnapshotTable.$inferInsert;
    const [view] = await db
        .insert(schema.conversationViewSnapshotTable)
        .values(viewValues)
        .returning();
    return { snapshot, result, view, viewValues };
}

// Each suite supplies the groups: labelled lineages for reads or actual
// participant memberships and frozen opinion metrics for deletion.
export async function seedAnalysisFrame({
    db,
    slug,
    matrix,
}: {
    db: PostgresJsDatabase;
    slug: string;
    matrix: Pick<
        typeof schema.analysisInputSnapshotTable.$inferInsert,
        "inputHash" | "payload" | "opinionCount" | "voteCount"
    >;
}) {
    const [project] = await db
        .insert(schema.projectTable)
        .values({ slug, title: "Frame test", directoryVisibility: "listed" })
        .returning();
    const [config] = await db
        .insert(schema.polisConversationConfigTable)
        .values({ aiLabelingEnabled: true })
        .returning();
    const [conversation] = await db
        .insert(schema.conversationTable)
        .values({
            slugId: slug,
            projectId: project.id,
            polisConfigId: config.id,
        })
        .returning();
    const [content] = await db
        .insert(schema.conversationContentTable)
        .values({ conversationId: conversation.id, title: "Frame test" })
        .returning();
    await db
        .update(schema.conversationTable)
        .set({ currentContentId: content.id })
        .where(eq(schema.conversationTable.id, conversation.id));
    const [spec] = await seedOpinionGroupSpecs({ db, keys: [slug] });
    const [variant] = await db
        .insert(schema.opinionGroupVariantTable)
        .values({ opinionGroupSpecId: spec.id, groupCount: 2 })
        .returning();
    const [input] = await db
        .insert(schema.analysisInputSnapshotTable)
        .values({
            conversationId: conversation.id,
            dataGeneration: 1,
            participantCount: 2,
            compression: "zstd",
            ...matrix,
        })
        .returning();
    const analysis = await seedAnalysisSnapshot({
        db,
        input,
        conversationContentId: content.id,
        opinionGroupSpecId: spec.id,
    });
    const [scope] = await db
        .insert(schema.opinionGroupLineageScopeTable)
        .values({
            conversationId: conversation.id,
            opinionGroupVariantId: variant.id,
        })
        .returning();
    const [candidate] = await db
        .insert(schema.opinionGroupCandidateTable)
        .values({
            snapshotResultId: analysis.result.id,
            opinionGroupVariantId: variant.id,
            scopeId: scope.id,
            outcome: "success",
        })
        .returning();
    await db
        .insert(schema.opinionGroupCandidateAssessmentTable)
        .values({ candidateId: candidate.id, selectionScore: 0.9 });
    return {
        project,
        config,
        conversation,
        content,
        spec,
        input,
        candidate,
        ...analysis,
    };
}

export async function seedOpinion({
    db,
    conversationId,
    conversationContentId,
    authorId,
    slugId,
    content,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    conversationContentId: number;
    authorId: string;
    slugId: string;
    content: string;
}) {
    const [opinion] = await db
        .insert(schema.opinionTable)
        .values({ conversationId, authorId, slugId })
        .returning();
    const [version] = await db
        .insert(schema.opinionContentTable)
        .values({
            opinionId: opinion.id,
            conversationContentId,
            content,
            contentPlainText: content,
        })
        .returning();
    await db
        .update(schema.opinionTable)
        .set({ currentContentId: version.id })
        .where(eq(schema.opinionTable.id, opinion.id));
    return { opinionId: opinion.id, opinionContentId: version.id, slugId };
}
