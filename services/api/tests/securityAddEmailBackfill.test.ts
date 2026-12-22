import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { drizzle } from "drizzle-orm/postgres-js";
import { test } from "vitest";
import {
    ensureAddEmailSecurityNotification,
    getNotifications,
    markNotificationsAsRead,
} from "../src/service/notification.js";
import { readDbFixtureSql } from "./dbFixture.js";
import { createTestPostgres } from "./testPostgres.js";

const schema = readDbFixtureSql("security-add-email-backfill.sql");
const schemaMigration = await readFile(
    new URL("../database/flyway/V0092__empty_micromax.sql", import.meta.url),
    "utf8",
);
const backfill = await readFile(
    new URL(
        "../database/flyway/V0092.1__backfill_add_email_security_notifications.sql",
        import.meta.url,
    ),
    "utf8",
);

test("backfills and maintains one sticky security notification until email verification", async ({
    onTestFinished,
}) => {
    const pg = createTestPostgres();
    onTestFinished(pg.stop);
    const { client } = await pg.start();
    await client.unsafe(`
        ${schema}
        CREATE TYPE notification_type_enum AS ENUM (
            'new_opinion', 'opinion_vote', 'export_started', 'export_completed',
            'export_failed', 'export_cancelled', 'import_started', 'import_completed', 'import_failed'
        );
        CREATE TABLE notification (
            id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            slug_id varchar(8) NOT NULL UNIQUE,
            user_id uuid NOT NULL,
            notification_type notification_type_enum NOT NULL,
            follow_up_conversation_id integer,
            is_read boolean NOT NULL DEFAULT false,
            created_at timestamp NOT NULL DEFAULT now()
        );
    `);
    await client.unsafe(schemaMigration);
    await client`
        INSERT INTO "user" (id, username, is_deleted) VALUES
            ('00000000-0000-4000-8000-000000000001', 'phone-only', false),
            ('00000000-0000-4000-8000-000000000002', 'passport-only', false),
            ('00000000-0000-4000-8000-000000000003', 'both-credentials', false),
            ('00000000-0000-4000-8000-000000000004', 'already-email', false),
            ('00000000-0000-4000-8000-000000000005', 'deleted-user', true),
            ('00000000-0000-4000-8000-000000000006', 'guest-only', false),
            ('00000000-0000-4000-8000-000000000007', 'former-phone', false),
            ('00000000-0000-4000-8000-000000000008', 'former-email', false);
        INSERT INTO phone (user_id, last_two_digits, "countryCallingCode", phone_hash) VALUES
            ('00000000-0000-4000-8000-000000000001', 11, '1', 'phone-one'),
            ('00000000-0000-4000-8000-000000000003', 33, '1', 'phone-three'),
            ('00000000-0000-4000-8000-000000000004', 44, '1', 'phone-four'),
            ('00000000-0000-4000-8000-000000000005', 55, '1', 'phone-five'),
            ('00000000-0000-4000-8000-000000000007', 77, '1', 'phone-seven'),
            ('00000000-0000-4000-8000-000000000008', 88, '1', 'phone-eight');
        UPDATE phone SET is_deleted = true WHERE phone_hash = 'phone-seven';
        INSERT INTO zk_passport (user_id, citizenship, nullifier, sex) VALUES
            ('00000000-0000-4000-8000-000000000002', 'USA', 'passport-two', 'X'),
            ('00000000-0000-4000-8000-000000000003', 'USA', 'passport-three', 'X');
        INSERT INTO email (email, type, user_id) VALUES
            ('verified@example.com', 'primary', '00000000-0000-4000-8000-000000000004'),
            ('former@example.com', 'primary', '00000000-0000-4000-8000-000000000008');
        UPDATE email SET is_deleted = true WHERE email = 'former@example.com';
    `.simple();

    await client.unsafe(backfill);
    await client.unsafe(backfill);
    const recipients = await client<{ username: string }[]>`
        SELECT u.username FROM notification n JOIN "user" u ON u.id = n.user_id
        WHERE n.security_key = 'add_email' AND NOT n.is_read AND length(n.slug_id) = 8
        ORDER BY u.username`;
    assert.deepEqual(
        recipients.map((row) => row.username),
        ["both-credentials", "former-email", "passport-only", "phone-only"],
    );

    async function countNotifications() {
        const [row] = await client<
            { total: number }[]
        >`SELECT count(*)::int AS total FROM notification`;
        return row.total;
    }
    const db = drizzle({ client });
    const phoneUserId = "00000000-0000-4000-8000-000000000001";
    await ensureAddEmailSecurityNotification({ db, userId: phoneUserId });
    await ensureAddEmailSecurityNotification({ db, userId: phoneUserId });
    assert.equal(await countNotifications(), 4);

    const newPhoneUserId = "00000000-0000-4000-8000-000000000006";
    await client`INSERT INTO phone (user_id, last_two_digits, "countryCallingCode", phone_hash)
            VALUES (${newPhoneUserId}, 66, '1', 'phone-six')`;
    await ensureAddEmailSecurityNotification({ db, userId: newPhoneUserId });
    await ensureAddEmailSecurityNotification({ db, userId: newPhoneUserId });
    assert.equal(await countNotifications(), 5);
    await ensureAddEmailSecurityNotification({
        db,
        userId: "00000000-0000-4000-8000-000000000004",
    });
    assert.equal(await countNotifications(), 5);

    const pending = await getNotifications({
        db,
        userId: phoneUserId,
        lastSlugId: undefined,
    });
    assert.equal(pending.stickyNotificationList.length, 1);
    assert.equal(pending.stickyNotificationList[0]?.isSticky, true);
    assert.equal(pending.notificationList.length, 0);
    await markNotificationsAsRead({
        db,
        userId: phoneUserId,
        scope: "legacy",
        notificationSlugIds: pending.stickyNotificationList.map(
            (item) => item.slugId,
        ),
    });
    const [notification] = await client<
        { is_read: boolean }[]
    >`SELECT is_read FROM notification WHERE user_id = ${phoneUserId}`;
    assert.equal(notification.is_read, false);

    await client`INSERT INTO email (email, type, user_id) VALUES ('added@example.com', 'primary', ${phoneUserId})`;
    const resolved = await getNotifications({
        db,
        userId: phoneUserId,
        lastSlugId: undefined,
    });
    assert.deepEqual(resolved.stickyNotificationList, []);
    await ensureAddEmailSecurityNotification({ db, userId: phoneUserId });
    assert.equal(await countNotifications(), 5);
}, 120_000);
