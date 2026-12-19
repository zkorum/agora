import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/postgres-js";
import { expect, it } from "vitest";
import {
    getLanguagePreferences,
    updateLanguagePreferences,
} from "../src/service/language.js";
import {
    userSpokenLanguagesTable,
    userTable,
} from "../src/shared-backend/schema.js";
import { Dto } from "../src/shared/types/dto.js";
import { readDbFixtureSql } from "./dbFixture.js";
import { createTestPostgres } from "./testPostgres.js";

it("initializes one default and reuses retired language rows on replacement", async () => {
    const pg = createTestPostgres();
    try {
        const { client } = await pg.start();
        await client.unsafe(readDbFixtureSql("auth-otp.sql"));
        const db = drizzle({ client });
        const userId = randomUUID();
        await db.insert(userTable).values({ id: userId, username: "polyglot" });
        const read = (currentDisplayLanguage: "fr" | "en") =>
            getLanguagePreferences({
                db,
                userId,
                request: { currentDisplayLanguage },
            });
        const save = (input: unknown) =>
            updateLanguagePreferences({
                db,
                userId,
                preferences: Dto.updateLanguagePreferencesRequest.parse(input),
            });
        const [first, other] = await Promise.all([read("fr"), read("en")]);
        expect(first).toEqual(other);
        expect(first.spokenLanguages).toEqual([first.displayLanguage]);
        await save({ spokenLanguages: ["en", "en", "fr"] });
        await save({ displayLanguage: "fr" });
        expect((await read("en")).spokenLanguages.sort()).toEqual(["en", "fr"]);
        await save({ spokenLanguages: ["fr"] });
        expect(await read("en")).toEqual({
            displayLanguage: "fr",
            spokenLanguages: ["fr"],
        });
        const rows = await db.select().from(userSpokenLanguagesTable);
        const english = rows.find((row) => row.languageCode === "en");
        expect(english).toMatchObject({
            isDeleted: true,
            deletedAt: expect.any(Date),
        });
        await save({ spokenLanguages: ["en", "en"] });
        expect(await read("fr")).toEqual({
            displayLanguage: "fr",
            spokenLanguages: ["en"],
        });
        expect(await db.select().from(userSpokenLanguagesTable)).toContainEqual(
            expect.objectContaining({
                id: english?.id,
                isDeleted: false,
                deletedAt: null,
            }),
        );
    } finally {
        await pg.stop();
    }
});
