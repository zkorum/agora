import { createHash } from "node:crypto";
import {
    accountDeletionReceiptTable,
    accountPurgeTaskTable,
    conversationExportRequestTable as exportRequest,
    userTable,
    deviceTable,
    zkPassportTable,
    phoneTable,
    emailTable,
} from "@/shared-backend/schema.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { nowZeroMs } from "@/shared/util.js";
import { revokeAllSessionsWithinTransaction } from "./authSession.js";
import { httpErrors } from "@fastify/sensible";
import { zodUsername } from "@/shared/types/zod.js";
import { lockAccountConversations } from "@/shared-backend/accountContributions.js";
import { cancelPendingOpinionTranslationWorkForUser } from "@/shared-backend/contentTranslationWork.js";
import { excludeAccountFromLiveInputs } from "./accountLiveInputs.js";
import { removeAccountOrganizationMemberships } from "./accountOrganizationLifecycle.js";
import type { Dto } from "@/shared/types/dto.js";
import { z } from "zod";

interface CheckUserNameExistProps {
    db: PostgresJsDatabase;
    username: string;
}

export async function checkUserNameInUse({
    db,
    username,
}: CheckUserNameExistProps): Promise<boolean> {
    const accounts = await getPrimaryDatabase(db)
        .select({ id: userTable.id })
        .from(userTable)
        .where(eq(userTable.username, username));
    return accounts.length > 0;
}

function usernameCandidates() {
    const adjectives = [
        "happy",
        "sad",
        "angry",
        "excited",
        "nervous",
        "brave",
        "calm",
        "curious",
        "eager",
        "fearful",
        "gentle",
        "graceful",
        "joyful",
        "kind",
        "lively",
        "polite",
        "proud",
        "silly",
        "witty",
        "zealous",
        "brisk",
        "jovial",
        "kindly",
        "amused",
        "annoyed",
        "anxious",
        "arrogant",
        "ashamed",
        "attentive",
        "bored",
        "bossy",
        "careful",
        "careless",
        "charming",
        "cheerful",
        "clumsy",
        "confident",
        "confused",
        "content",
        "creative",
        "critical",
        "cruel",
        "daring",
        "decisive",
        "delighted",
        "diligent",
        "efficient",
        "elated",
        "energetic",
        "envious",
        "exhausted",
        "fearless",
        "fierce",
        "generous",
        "grateful",
        "greedy",
        "grumpy",
        "guilty",
        "helpful",
        "honest",
        "hopeful",
        "humble",
        "humorous",
        "impatient",
        "inspired",
        "jealous",
        "lazy",
        "loving",
        "loyal",
        "motivated",
        "naughty",
        "neat",
        "observant",
        "organized",
        "outgoing",
        "patient",
        "peaceful",
        "playful",
        "practical",
        "punctual",
        "quiet",
        "reliable",
        "sarcastic",
        "satisfied",
        "sensitive",
        "serious",
        "shy",
        "sociable",
        "stubborn",
        "talented",
        "tolerant",
        "versatile",
        "vigilant",
    ];

    const colors = [
        "Red",
        "Blue",
        "Green",
        "Yellow",
        "Orange",
        "Purple",
        "Pink",
        "Brown",
        "Black",
        "White",
        "Gray",
        "Cyan",
        "Magenta",
        "Maroon",
        "Olive",
        "Lime",
        "Teal",
        "Navy",
        "Coral",
        "Lavender",
        "Beige",
        "Mint",
        "Peach",
        "Gold",
        "Silver",
        "Bronze",
        "Ivory",
        "Indigo",
        "Violet",
        "Crimson",
        "Scarlet",
        "Emerald",
        "Sapphire",
        "Amber",
        "Ruby",
        "Topaz",
        "Fuchsia",
        "Plum",
        "Mauve",
        "Salmon",
        "Khaki",
        "Mustard",
        "Tangerine",
        "Azure",
        "Cerulean",
        "Burgundy",
        "Cobalt",
        "Copper",
        "Eggplant",
        "Honeydew",
        "Jade",
        "Lilac",
        "Mahogany",
        "Moss",
        "Ochre",
        "Papaya",
        "Pear",
        "Pine",
        "Raspberry",
        "Rose",
        "Sand",
        "Seafoam",
        "Slate",
        "Sunflower",
        "Tawny",
        "Thistle",
        "Umber",
        "Vanilla",
        "Wheat",
        "Wine",
        "Zaffre",
        "Amethyst",
        "Blush",
        "Carmine",
        "Denim",
        "Ecru",
        "Fern",
        "Ginger",
        "Hazel",
        "Jasmine",
        "Lemon",
        "Mango",
        "Nectarine",
        "Opal",
        "Quartz",
        "Raven",
        "Saffron",
        "BurlyWood",
        "CadetBlue",
        "Chocolate",
        "Cornsilk",
        "DarkBlue",
        "DarkCyan",
        "Bisque",
        "FireBrick",
        "HotPink",
        "Rust",
        "Sunset",
        "Turquoise",
        "Linen",
        "Daffodil",
        "Tan",
        "Cinnamon",
        "Peru",
        "Cherry",
        "Poppy",
        "Tomato",
        "Marigold",
        "Pinecone",
        "Snow",
        "SkyBlue",
        "Zinc",
    ];

    const animals = [
        "Lion",
        "Tiger",
        "Elephant",
        "Giraffe",
        "Zebra",
        "Kangaroo",
        "Panda",
        "Koala",
        "Penguin",
        "Dolphin",
        "Whale",
        "Shark",
        "Octopus",
        "Jellyfish",
        "Starfish",
        "Seahorse",
        "Turtle",
        "Crocodile",
        "Alligator",
        "Snake",
        "Lizard",
        "Frog",
        "Toad",
        "Rabbit",
        "Hare",
        "Squirrel",
        "Chipmunk",
        "Beaver",
        "Otter",
        "Raccoon",
        "Fox",
        "Wolf",
        "Bear",
        "Deer",
        "Moose",
        "Elk",
        "Bison",
        "Buffalo",
        "Horse",
        "Donkey",
        "Camel",
        "Llama",
        "Alpaca",
        "Goat",
        "Sheep",
        "Cow",
        "Pig",
        "Chicken",
        "Duck",
        "Goose",
        "Turkey",
        "Peacock",
        "Parrot",
        "Sparrow",
        "Robin",
        "Eagle",
        "Hawk",
        "Falcon",
        "Owl",
        "Bat",
        "Butterfly",
        "Bee",
        "Ant",
        "Spider",
        "Scorpion",
        "Crab",
        "Lobster",
        "Shrimp",
        "Clam",
        "Oyster",
        "Snail",
        "Slug",
        "Worm",
        "Moth",
        "Dragonfly",
        "Cricket",
        "Beetle",
        "Ladybug",
        "Firefly",
        "Centipede",
        "Millipede",
        "Mole",
        "Hedgehog",
        "Porcupine",
        "Armadillo",
        "Skunk",
        "Badger",
        "Weasel",
        "Ferret",
        "Mongoose",
        "Meerkat",
        "Hyena",
        "Jackal",
        "Cheetah",
        "Leopard",
        "Jaguar",
        "Cougar",
        "Lynx",
    ];

    const plants = [
        "AloeVera",
        "Cactus",
        "Tulip",
        "Lily",
        "Rose",
        "Fern",
        "Daisy",
        "Iris",
        "Pine",
        "Mint",
        "Basil",
        "Clover",
        "Thyme",
        "Orchid",
        "Peony",
        "Violet",
        "Sage",
        "Sunset",
        "Fuchsia",
        "Zinnia",
        "Begonia",
        "Cypress",
        "Mimosa",
        "Azalea",
        "Geranium",
        "Lotus",
        "Bamboo",
        "Cress",
        "Freesia",
        "Poppy",
        "Anemone",
        "Jasmine",
        "Tuberose",
        "Cabbage",
        "Kale",
        "Oregano",
        "Bayleaf",
        "Aster",
        "Ivy",
        "Primrose",
        "Maranta",
        "Pansy",
        "Cotton",
        "Jade",
        "Lobelia",
        "Pinecone",
        "Sedum",
        "Cineraria",
        "Heliconia",
        "Lantana",
        "Fennel",
        "Calendula",
        "Bromeliad",
        "Vinca",
        "Pothos",
        "Chives",
        "Coleus",
        "Dracaena",
        "Gerbera",
        "Wisteria",
        "Yucca",
        "Zebra",
        "Coriander",
        "Lavender",
        "Chili",
        "Tomato",
        "Radish",
        "Cucumber",
        "Pepper",
        "Papaya",
        "Oats",
        "Ginger",
        "Taro",
        "Mango",
        "Lemon",
        "Saffron",
        "Lavandula",
        "Dahlia",
        "Rhubarb",
        "Aubergine",
        "Calla",
        "Wormwood",
        "Aloe",
        "Succulent",
        "Sunflower",
        "Amaryllis",
        "Hops",
        "Mandarin",
        "Kiwifruit",
        "Petunia",
        "Rosemary",
        "Dandelion",
        "Zucchini",
        "Lettuce",
        "Cilantro",
        "Cyclamen",
        "Squash",
        "Pineapple",
        "Daffodil",
    ];

    const getRandomWord = (wordList: string[]) => {
        return wordList[
            Math.floor(Math.random() * wordList.length)
        ].toLowerCase();
    };

    const names: string[] = [];
    for (let digits = 0; digits < 10; digits++) {
        for (let attempt = 0; attempt < 3; attempt++) {
            const first = getRandomWord(
                Math.random() < 0.5 ? adjectives : colors,
            );
            const second = getRandomWord(
                Math.random() < 0.5 ? animals : plants,
            );
            const suffix =
                digits === 0
                    ? ""
                    : "_" +
                      Math.floor(Math.random() * 10 ** digits)
                          .toString()
                          .padStart(digits, "0");
            const name = zodUsername.safeParse(`${first}_${second}${suffix}`);
            if (name.success) {
                names.push(name.data);
                break;
            }
        }
    }
    return names;
}

interface GenerateUnusedRandomUsernameProps {
    db: PostgresJsDatabase;
}

export async function generateUnusedRandomUsername({
    db,
}: GenerateUnusedRandomUsernameProps) {
    const candidates = usernameCandidates();
    const accounts = await getPrimaryDatabase(db)
        .select({ username: userTable.username })
        .from(userTable)
        .where(inArray(userTable.username, candidates));
    const taken = new Set(accounts.map(({ username }) => username));
    const available = candidates.find((candidate) => !taken.has(candidate));
    if (available === undefined) {
        throw httpErrors.internalServerError(
            "Failed to generate a unique username",
        );
    }

    return available;
}

interface SubmitUsernameChangeProps {
    db: PostgresJsDatabase;
    username: string;
    userId: string;
}

export async function submitUsernameChange({
    db,
    username,
    userId,
}: SubmitUsernameChangeProps) {
    try {
        await updateAccountUsername({ db, userId, username });
    } catch (error) {
        if (!isUsernameConflict(error)) throw error;
        throw httpErrors.badRequest("The requested username is already in use");
    }
}

const usernameConflict = z.object({
    code: z.literal("23505"),
    constraint_name: z.enum(["user_username_unique", "user_username_key"]),
});

function isUsernameConflict(error: unknown) {
    return (
        error instanceof Error &&
        usernameConflict.safeParse(error.cause).success
    );
}

async function updateAccountUsername({
    db,
    userId,
    username,
}: SubmitUsernameChangeProps) {
    const userTableResponse = await getPrimaryDatabase(db)
        .update(userTable)
        .set({
            username,
            updatedAt: nowZeroMs(),
        })
        .where(eq(userTable.id, userId))
        .returning({ userId: userTable.id });
    if (userTableResponse.length != 1) {
        throw httpErrors.internalServerError(
            "Failed to update the user table with the new username",
        );
    }
}

export async function changeSettingsUsername({
    db,
    userId,
    username,
    expectedUsername,
}: SubmitUsernameChangeProps & { expectedUsername: string }): Promise<{
    outcome: "saved" | "changed" | "taken";
}> {
    try {
        return await getPrimaryDatabase(db).transaction(async (tx) => {
            const accounts = await tx
                .select({ username: userTable.username })
                .from(userTable)
                .where(
                    and(
                        eq(userTable.id, userId),
                        eq(userTable.isDeleted, false),
                        isNull(userTable.authRestrictedAt),
                    ),
                )
                .for("no key update");
            const account = accounts.at(0);
            if (!account) throw httpErrors.forbidden();
            if (account.username === username) return { outcome: "saved" };
            if (account.username !== expectedUsername)
                return { outcome: "changed" };
            await updateAccountUsername({ db: tx, username, userId });
            return { outcome: "saved" };
        });
    } catch (error) {
        if (isUsernameConflict(error)) {
            return { outcome: "taken" };
        }
        throw error;
    }
}

interface DeleteAccountProps {
    db: PostgresJsDatabase;
    userId: string;
    // Guest sign-in transfers its proving key and has its own outcome.
    didWrite?: string;
    replay?: { acceptedAt: Date; journalEntryId: string };
}

function deletionDeviceDigest(didWrite: string) {
    return createHash("sha256")
        .update("account-deletion:")
        .update(didWrite)
        .digest("hex");
}

export async function readAccountDeletionOutcome({
    db,
    didWrite,
}: {
    db: PostgresJsDatabase;
    didWrite: string;
}): Promise<{ kind: "deleted" | "active" | "unconfirmed" }> {
    const primary = getPrimaryDatabase(db);
    const accounts = await primary
        .select({
            isDeleted: userTable.isDeleted,
            reason: userTable.deletionReason,
            requestedAt: userTable.deletionRequestedAt,
        })
        .from(deviceTable)
        .innerJoin(userTable, eq(userTable.id, deviceTable.userId))
        .where(eq(deviceTable.didWrite, didWrite));
    const account = accounts.at(0);
    if (account && !account.isDeleted) return { kind: "active" };
    if (account) {
        return account.reason === "account_deletion" &&
            account.requestedAt !== null
            ? { kind: "deleted" }
            : { kind: "unconfirmed" };
    }
    const receipt = accountDeletionReceiptTable;
    const confirmations = await primary
        .select({ expiresAt: receipt.expiresAt })
        .from(receipt)
        .where(
            and(
                eq(receipt.deviceDigest, deletionDeviceDigest(didWrite)),
                gt(
                    receipt.expiresAt,
                    sql`clock_timestamp() AT TIME ZONE 'UTC'`,
                ),
            ),
        );
    return { kind: confirmations.length > 0 ? "deleted" : "unconfirmed" };
}

export async function deleteUserAccount({
    db,
    userId,
    didWrite,
    replay,
}: DeleteAccountProps): Promise<z.infer<typeof Dto.deleteUserAccountResponse>> {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const activeUsers = await tx
            .select({ id: userTable.id })
            .from(userTable)
            .where(
                and(eq(userTable.id, userId), eq(userTable.isDeleted, false)),
            )
            .for("no key update");
        // Repeated requests preserve the original deletion time and input generation.
        if (activeUsers.length === 0) return { success: true };
        if (didWrite !== undefined) {
            const devices = await tx
                .select({ id: deviceTable.userId })
                .from(deviceTable)
                .where(
                    and(
                        eq(deviceTable.didWrite, didWrite),
                        eq(deviceTable.userId, userId),
                    ),
                )
                .for("update");
            if (devices.length === 0)
                throw httpErrors.unauthorized("Device changed");
        }
        // Account/source triggers acquire AI/scoring fences. Conversation locks
        // must precede that mutation, matching statement edits and vote persistence.
        await lockAccountConversations({ db: tx, userId });
        const memberships = await removeAccountOrganizationMemberships({
            db: tx,
            userId,
        });
        if (!memberships.success) return memberships;
        const now = replay?.acceptedAt ?? memberships.now;
        await tx
            .update(userTable)
            .set({
                isDeleted: true,
                contributionRevision: sql`${userTable.contributionRevision} + 1`,
                deletedAt: now,
                deletionReason: "account_deletion",
                deletionRequestedAt: now,
                updatedAt: now,
            })
            .where(eq(userTable.id, userId));

        await tx.insert(accountPurgeTaskTable).values({
            userId,
            journalEntryId: replay?.journalEntryId,
        });
        // The export worker fences capture and publication on a live request.
        // Keep its requester until any claimed generation has drained.
        await tx
            .update(exportRequest)
            .set({ deletedAt: now, updatedAt: now })
            .where(
                and(
                    eq(exportRequest.userId, userId),
                    eq(exportRequest.status, "processing"),
                    isNull(exportRequest.deletedAt),
                ),
            );
        if (didWrite !== undefined) {
            // Bound confirmation to the signing key for the cleanup horizon.
            await tx.insert(accountDeletionReceiptTable).values({
                deviceDigest: deletionDeviceDigest(didWrite),
                createdAt: now,
                expiresAt: new Date(now.getTime() + 15 * 86400_000),
            });
        }

        // Update denormalized isDeleted flag in credential tables
        await tx
            .update(zkPassportTable)
            .set({
                isDeleted: true,
                updatedAt: now,
            })
            .where(
                and(
                    eq(zkPassportTable.userId, userId),
                    eq(zkPassportTable.isDeleted, false),
                ),
            );

        await tx
            .update(phoneTable)
            .set({
                isDeleted: true,
                updatedAt: now,
            })
            .where(
                and(
                    eq(phoneTable.userId, userId),
                    eq(phoneTable.isDeleted, false),
                ),
            );

        await tx
            .update(emailTable)
            .set({
                isDeleted: true,
                updatedAt: now,
            })
            .where(
                and(
                    eq(emailTable.userId, userId),
                    eq(emailTable.isDeleted, false),
                ),
            );

        await cancelPendingOpinionTranslationWorkForUser({
            db: tx,
            userId,
            now,
        });

        await excludeAccountFromLiveInputs({
            db: tx,
            userId,
            hiddenAt: now,
        });
        await revokeAllSessionsWithinTransaction({
            db: tx,
            userId,
            now,
            reason: "account_deleted",
        });
        return { success: true };
    });
}
