import { httpErrors } from "@fastify/sensible";
import { and, eq, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type { signupOutcomeResponse } from "@/shared/types/dto-auth.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    organizationHandleTable as handles,
    organizationLocalizationTable as localization,
    organizationTable as org,
    organizationMembershipTable as membership,
    projectTable as project,
    signupOutcomeTable as signup,
    userTable as user,
} from "@/shared-backend/schema.js";
import { initialWorkspaceNames } from "./initialWorkspaceNames.js";
import { getOrCreateInitialWorkspace } from "./projectAccess.js";
import { projectManagementMembership } from "./draftManagementAccess.js";
import { submitUsernameChange } from "./account.js";
import { tryMakeOrganizationHandleCurrent } from "./organizationHandles.js";

export async function provisionSignup({
    tx,
    userId,
    attemptId,
    currentDisplayLanguage,
}: {
    tx: PostgresTransaction;
    userId: string;
    attemptId: string;
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
}) {
    const { organizationId, projectId } = await getOrCreateInitialWorkspace({
        tx,
        userId,
        displayLanguage: currentDisplayLanguage,
        initialVisibility: "unlisted",
    });
    const owner = (
        await tx
            .select({ username: user.username, handle: handles.handle })
            .from(membership)
            .innerJoin(user, eq(user.id, membership.userId))
            .innerJoin(
                handles,
                and(
                    eq(handles.organizationId, membership.organizationId),
                    eq(handles.isCurrent, true),
                ),
            )
            .where(
                and(
                    eq(membership.organizationId, organizationId),
                    eq(membership.userId, userId),
                    eq(membership.role, "admin"),
                    isNull(membership.deletedAt),
                ),
            )
            .for("share", { of: membership })
    ).at(0);
    if (!owner)
        throw httpErrors.conflict("Initial organization is unavailable");
    await tx.insert(signup).values({
        userId,
        attemptId,
        projectId,
        organizationId,
        initialUsername: owner.username,
        initialHandle: owner.handle,
    });
}

interface SignupRequest {
    db: PostgresJsDatabase;
    userId: string;
    attemptId: string;
}

export async function readSignupOutcome({
    db,
    userId,
    attemptId,
}: SignupRequest): Promise<z.infer<typeof signupOutcomeResponse>> {
    const primary = getPrimaryDatabase(db);
    const result = (
        await primary
            .select({
                projectSlugId: project.slugId,
                usernameConfirmed: signup.usernameConfirmed,
            })
            .from(signup)
            .innerJoin(project, eq(project.id, signup.projectId))
            .where(
                and(
                    eq(signup.userId, userId),
                    eq(signup.attemptId, attemptId),
                    isNull(project.deletedAt),
                    projectManagementMembership({ db: primary, userId }),
                ),
            )
    ).at(0);
    return result
        ? { kind: "signup", userId, ...result }
        : { kind: "no-signup" };
}

// Another organization can claim the same candidate concurrently.
async function renameInitialHandle({
    tx,
    organizationId,
    username,
}: {
    tx: PostgresTransaction;
    organizationId: number;
    username: string;
}) {
    for (let suffix = 1; ; suffix++) {
        const handle =
            suffix === 1 ? username : `${username}-${String(suffix)}`;
        if (
            await tryMakeOrganizationHandleCurrent({
                tx,
                organizationId,
                handle,
            })
        )
            return;
    }
}

export async function confirmSignupUsername({
    db,
    userId,
    attemptId,
    username,
}: SignupRequest & { username: string }) {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const account = (
            await tx
                .select({ username: user.username })
                .from(user)
                .where(
                    and(
                        eq(user.id, userId),
                        eq(user.isDeleted, false),
                        isNull(user.authRestrictedAt),
                    ),
                )
                .for("no key update")
        ).at(0);
        const receipt = (
            await tx
                .select()
                .from(signup)
                .where(
                    and(
                        eq(signup.userId, userId),
                        eq(signup.attemptId, attemptId),
                    ),
                )
        ).at(0);
        if (!receipt || !account) throw httpErrors.notFound();
        if (
            receipt.usernameConfirmed ||
            account.username !== receipt.initialUsername
        ) {
            if (username !== account.username)
                throw httpErrors.conflict("Username already changed");
        } else if (username !== account.username) {
            try {
                await submitUsernameChange({ db: tx, userId, username });
            } catch (error) {
                const cause = error instanceof Error ? error.cause : undefined;
                if (
                    typeof cause === "object" &&
                    cause !== null &&
                    "constraint_name" in cause &&
                    cause.constraint_name === "user_username_unique"
                )
                    throw httpErrors.badRequest(
                        "The requested username is already in use",
                    );
                throw error;
            }
            const organization = (
                await tx
                    .select()
                    .from(org)
                    .where(
                        and(
                            eq(org.id, receipt.organizationId),
                            isNull(org.deletedAt),
                        ),
                    )
                    .for("update")
            ).at(0);
            const admin = (
                await tx
                    .select({ id: membership.id })
                    .from(membership)
                    .where(
                        and(
                            eq(
                                membership.organizationId,
                                receipt.organizationId,
                            ),
                            eq(membership.userId, userId),
                            eq(membership.role, "admin"),
                            isNull(membership.deletedAt),
                        ),
                    )
                    .for("share")
            ).at(0);
            if (organization && admin) {
                const { organizationName } =
                    initialWorkspaceNames[organization.defaultLanguageCode];
                const initialName = organization.displayName;
                // Signups started before localization used the English default.
                const hasDefaultName =
                    initialName === organizationName(receipt.initialUsername) ||
                    initialName ===
                        initialWorkspaceNames.en.organizationName(
                            receipt.initialUsername,
                        );
                const current = (
                    await tx
                        .select({ handle: handles.handle })
                        .from(handles)
                        .where(
                            and(
                                eq(handles.organizationId, organization.id),
                                eq(handles.isCurrent, true),
                            ),
                        )
                ).at(0);
                if (
                    hasDefaultName &&
                    current?.handle === receipt.initialHandle
                ) {
                    await renameInitialHandle({
                        tx,
                        organizationId: organization.id,
                        username,
                    });
                    const displayName = organizationName(username);
                    await tx
                        .update(org)
                        .set({ displayName, updatedAt: new Date() })
                        .where(eq(org.id, organization.id));
                    await tx
                        .update(localization)
                        .set({ displayName, updatedAt: new Date() })
                        .where(
                            and(
                                eq(
                                    localization.organizationId,
                                    organization.id,
                                ),
                                eq(
                                    localization.languageCode,
                                    organization.defaultLanguageCode,
                                ),
                                eq(localization.displayName, initialName),
                            ),
                        );
                }
            }
        }
        await tx
            .update(signup)
            .set({ usernameConfirmed: true })
            .where(eq(signup.userId, userId));
        return await readSignupOutcome({ db: tx, userId, attemptId });
    });
}
