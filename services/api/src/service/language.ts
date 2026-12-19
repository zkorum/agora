import { and, eq, notInArray } from "drizzle-orm";
import type { PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    userDisplayLanguageTable,
    userSpokenLanguagesTable,
    userTable,
} from "@/shared-backend/schema.js";
import type {
    GetLanguagePreferencesRequest,
    GetLanguagePreferencesResponse,
    UpdateLanguagePreferencesRequest,
} from "@/shared/types/dto.js";

interface LanguagePreferencesScope {
    db: PostgresDatabase;
    userId: string;
}

export async function readSpokenLanguages({
    db,
    userId,
}: LanguagePreferencesScope) {
    const rows = await db
        .select({ languageCode: userSpokenLanguagesTable.languageCode })
        .from(userSpokenLanguagesTable)
        .where(
            and(
                eq(userSpokenLanguagesTable.userId, userId),
                eq(userSpokenLanguagesTable.isDeleted, false),
            ),
        );
    return rows.map(({ languageCode }) => languageCode);
}

// A first read and a replacement can both start with no language rows to lock.
async function lockPreferences({
    tx,
    userId,
}: {
    tx: PostgresTransaction;
    userId: string;
}) {
    await tx
        .select({ id: userTable.id })
        .from(userTable)
        .where(eq(userTable.id, userId))
        .for("no key update");
}

async function activateSpokenLanguages({
    tx,
    userId,
    languages,
}: {
    tx: PostgresTransaction;
    userId: string;
    languages: GetLanguagePreferencesResponse["spokenLanguages"];
}) {
    await tx
        .insert(userSpokenLanguagesTable)
        .values(languages.map((languageCode) => ({ userId, languageCode })))
        .onConflictDoUpdate({
            target: [
                userSpokenLanguagesTable.userId,
                userSpokenLanguagesTable.languageCode,
            ],
            set: { isDeleted: false, deletedAt: null, createdAt: new Date() },
            setWhere: eq(userSpokenLanguagesTable.isDeleted, true),
        });
}

export async function getLanguagePreferences({
    db,
    userId,
    request: { currentDisplayLanguage },
}: LanguagePreferencesScope & {
    request: GetLanguagePreferencesRequest;
}): Promise<GetLanguagePreferencesResponse> {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        let spokenLanguages = await readSpokenLanguages({ db: tx, userId });
        if (spokenLanguages.length === 0) {
            await lockPreferences({ tx, userId });
            spokenLanguages = await readSpokenLanguages({ db: tx, userId });
            if (spokenLanguages.length === 0) {
                spokenLanguages = [currentDisplayLanguage];
                await activateSpokenLanguages({
                    tx,
                    userId,
                    languages: spokenLanguages,
                });
            }
        }

        const displayRows = await tx
            .select({ languageCode: userDisplayLanguageTable.languageCode })
            .from(userDisplayLanguageTable)
            .where(eq(userDisplayLanguageTable.userId, userId));
        const display = displayRows.at(0);
        if (display)
            return { spokenLanguages, displayLanguage: display.languageCode };

        const [saved] = await tx
            .insert(userDisplayLanguageTable)
            .values({ userId, languageCode: currentDisplayLanguage })
            .onConflictDoUpdate({
                target: userDisplayLanguageTable.userId,
                set: { languageCode: userDisplayLanguageTable.languageCode },
            })
            .returning({ languageCode: userDisplayLanguageTable.languageCode });
        return { spokenLanguages, displayLanguage: saved.languageCode };
    });
}

export async function updateLanguagePreferences({
    db,
    userId,
    preferences: { spokenLanguages, displayLanguage },
}: LanguagePreferencesScope & {
    preferences: UpdateLanguagePreferencesRequest;
}): Promise<void> {
    await getPrimaryDatabase(db).transaction(async (tx) => {
        if (spokenLanguages !== undefined) {
            await lockPreferences({ tx, userId });
            await tx
                .update(userSpokenLanguagesTable)
                .set({ isDeleted: true, deletedAt: new Date() })
                .where(
                    and(
                        eq(userSpokenLanguagesTable.userId, userId),
                        eq(userSpokenLanguagesTable.isDeleted, false),
                        notInArray(
                            userSpokenLanguagesTable.languageCode,
                            spokenLanguages,
                        ),
                    ),
                );
            await activateSpokenLanguages({
                tx,
                userId,
                languages: spokenLanguages,
            });
        }
        if (displayLanguage !== undefined) {
            await tx
                .insert(userDisplayLanguageTable)
                .values({ userId, languageCode: displayLanguage })
                .onConflictDoUpdate({
                    target: userDisplayLanguageTable.userId,
                    set: {
                        languageCode: displayLanguage,
                        updatedAt: new Date(),
                    },
                });
        }
    });
}
