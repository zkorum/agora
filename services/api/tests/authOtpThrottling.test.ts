import { AxiosHeaders } from "axios";
import axios from "axios";
import { eq } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type postgres from "postgres";
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import type { PhoneAuth } from "../src/service/auth.js";
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { resolveCountryPhoneAuth } from "../src/service/phoneCountryPolicy.js";
import {
    defaultPhoneAuthenticationCountries,
    defaultPhoneRegistrationCountries,
} from "../src/shared/types/phone-country-policy.js";
import type { SupportedCountryCallingCode } from "../src/shared/types/zod.js";

import { readDbFixtureSql } from "./dbFixture.js";
import { createTestPostgres } from "./testPostgres.js";

process.env.NODE_ENV = "test";
process.env.CORS_ORIGIN_LIST = "http://localhost:9000";
const TEST_PEPPER = Buffer.from("0123456789abcdef0123456789abcdef").toString(
    "base64",
);
process.env.PEPPERS = TEST_PEPPER;
process.env.VERIFICATOR_SVC_BASE_URL = "http://localhost:3000";

const authService = await import("../src/service/auth.js");
const authUtilService = await import("../src/service/authUtil.js");
const { mergeGuestIntoVerifiedUser } = await import("../src/service/merge.js");
const { applyReviewedManifest } =
    await import("../scripts/import-blocked-phones.js");
const { incidentManifestSchema } =
    await import("../scripts/twilioIncidentManifestSchema.js");
const authSessionService = await import("../src/service/authSession.js");
const { initializeRealtimeDispatch, fetchDeliveredEventUpperBound } =
    await import("../src/service/realtimeEventDispatch.js");
const schema = await import("../src/shared-backend/schema.js");

const {
    authAttemptEmailTable,
    authAttemptPhoneTable,
    blockedPhoneNumberTable,
    deviceTable,
    emailTable,
    otpEmailDestinationStateTable,
    otpPhoneDestinationStateTable,
    phoneTable,
    realtimeEventOutboxTable,
    userTable,
    userDisplayLanguageTable,
} = schema;

const SESSION_EXPIRY = new Date("2100-01-01T00:00:00.000Z");
let currentNow = new Date("2026-01-01T00:00:00.000Z");

const enabledPhoneAuth = {
    mode: "enabled",
    minimumResponseTimeMs: 0,
    responseJitterMs: 0,
    delivery: {
        type: "local",
        testCode: 0,
        speciallyAuthorizedPhones: [],
    },
} satisfies PhoneAuth;
const loginOnlyPhoneAuth = {
    ...enabledPhoneAuth,
    mode: "login_only",
} satisfies PhoneAuth;
const disabledPhoneAuth = { mode: "disabled" } satisfies PhoneAuth;

function createLatch(): { promise: Promise<void>; release: () => void } {
    let resolveLatch: (() => void) | undefined;
    const promise = new Promise<void>((resolve) => {
        resolveLatch = resolve;
    });
    return {
        promise,
        release: () => {
            resolveLatch?.();
        },
    };
}

function setCurrentNow(value: string | Date) {
    currentNow = value instanceof Date ? value : new Date(value);
}

describe("OTP destination throttling", () => {
    const pg = createTestPostgres();
    let sqlClient: postgres.Sql;
    let db: PostgresJsDatabase;

    beforeAll(async () => {
        ({ client: sqlClient } = await pg.start({ max: 5 }));
        db = drizzle({ client: sqlClient });

        await sqlClient.unsafe(readDbFixtureSql("auth-otp.sql"));
    }, 120000);

    afterAll(pg.stop, 120000);

    beforeEach(async () => {
        await sqlClient.unsafe(`
            TRUNCATE TABLE
                "realtime_event_dispatch_state",
                "realtime_event_outbox",
                "event_ticket",
                "user_spoken_languages",
                "opinion",
                "organization_membership",
                "vote",
                "conversation",
                "project_organization_ownership",
                "otp_email_destination_state",
                "otp_phone_destination_state",
                "notification",
                "auth_attempt_email",
                "auth_attempt_phone",
                "blocked_phone_number",
                "phone_sms_budget_alert",
                "phone_sms_budget_reservation",
                "phone_sms_budget_policy",
                "email",
                "phone",
                "user_display_language",
                "zk_passport",
                "device",
                "user"
            RESTART IDENTITY;
        `);
        setCurrentNow("2026-01-01T00:00:00.000Z");
    }, 30000);

    async function createGuestDevice(didWrite: string) {
        const userId = crypto.randomUUID();
        const username = didWrite.replace(/[^a-z0-9]/gi, "").slice(-20);
        await db.insert(userTable).values({
            id: userId,
            username,
        });
        await db.insert(deviceTable).values({
            didWrite,
            userId,
            userAgent: "test-agent",
            sessionExpiry: SESSION_EXPIRY,
        });
        return { userId };
    }

    it("never applies guest admission to a newly registered account", async () => {
        const didWrite = "did:test:guest-registration-race";
        const { userId } = await createGuestDevice(didWrite);
        const register = () =>
            authService.getOrRegisterGuestUserId({
                db,
                didWrite,
                now: currentNow,
                userAgent: "test-agent",
                currentDisplayLanguage: "en",
            });
        const lookup = vi.spyOn(authUtilService, "getDeviceStatus");
        try {
            // The competing insert becomes visible at the unique device constraint.
            lookup.mockResolvedValueOnce(
                authUtilService.anonymousDeviceStatus(),
            );
            expect(await register()).toBe(userId);
            await db.insert(emailTable).values({
                userId,
                email: "registered@example.org",
                type: "primary",
            });
            await expect(register()).rejects.toMatchObject({ statusCode: 401 });
            setCurrentNow(SESSION_EXPIRY);
            lookup.mockResolvedValueOnce(
                authUtilService.anonymousDeviceStatus(),
            );
            await expect(register()).rejects.toMatchObject({ statusCode: 401 });
            await expect(register()).rejects.toMatchObject({ statusCode: 401 });
            expect(await db.$count(userTable)).toBe(1);
        } finally {
            lookup.mockRestore();
        }
    });

    it("reads guest and registered sessions without disclosing credentials or renewing expiry", async () => {
        const didWrite = "did:test:passive-session";
        const read = () =>
            authUtilService.readActiveSession({
                db,
                didWrite,
                now: currentNow,
            });
        expect(await read()).toEqual({ kind: "visitor" });
        const { userId } = await createGuestDevice(didWrite);
        expect(await read()).toEqual({ kind: "guest", userId });

        const expiry = new Date(currentNow.getTime() + 60_000);
        await db
            .update(deviceTable)
            .set({ sessionExpiry: expiry })
            .where(eq(deviceTable.didWrite, didWrite));
        await db.insert(emailTable).values({
            userId,
            email: "passive-session@example.org",
            type: "primary",
        });
        expect(await read()).toEqual({ kind: "signed-in", userId });
        setCurrentNow(expiry);
        expect(await read()).toEqual({ kind: "signed-out" });
    });

    it("stops disclosing account details and personalizing reads when a session ends", async () => {
        const current = "did:test:reader-current";
        const other = "did:test:reader-other";
        const read = async (didWrite: string) => {
            const status = await authUtilService.getDeviceStatus({
                db,
                didWrite,
                now: currentNow,
            });
            return {
                userId: authUtilService.getPersonalizationUserId(status),
                login: authUtilService.getReaderLoginStatus(status),
            };
        };
        const anonymous = {
            userId: undefined,
            login: {
                isKnown: false,
                isRegistered: false,
                isLoggedIn: false,
                credentials: { email: null, phone: null, rarimo: null },
            },
        };
        expect(await read(current)).toStrictEqual(anonymous);
        const { userId } = await createGuestDevice(current);
        expect(await read(current)).toMatchObject({
            userId,
            login: { isKnown: true, isRegistered: false, userId },
        });

        const email = "reader@example.org";
        await db.insert(emailTable).values({ userId, email, type: "primary" });
        const expired = "did:test:reader-expired";
        const device = { userId, userAgent: "test-agent" };
        await db.insert(deviceTable).values([
            { ...device, didWrite: other, sessionExpiry: SESSION_EXPIRY },
            { ...device, didWrite: expired, sessionExpiry: currentNow },
        ]);
        expect(await read(expired)).toStrictEqual(anonymous);
        const active = await read(current);
        expect(active).toMatchObject({
            userId,
            login: { isLoggedIn: true, userId, credentials: { email } },
        });

        await authSessionService.revokeSession({
            db,
            userId,
            currentDidWrite: current,
            didWrite: other,
        });
        setCurrentNow(new Date());
        expect(await read(other)).toStrictEqual(anonymous);
        expect(await read(current)).toStrictEqual(active);

        await authSessionService.revokeCurrentSession({
            db,
            didWrite: current,
            now: currentNow,
        });
        expect(await read(current)).toStrictEqual(anonymous);
    });

    async function expectNoDisplayLanguagePreferences(userId: string) {
        const displayLanguages = await db
            .select()
            .from(userDisplayLanguageTable)
            .where(eq(userDisplayLanguageTable.userId, userId));

        expect(displayLanguages).toHaveLength(0);
    }

    function getWrongCode(actualCode: number): number {
        return actualCode === 111111 ? 222222 : 111111;
    }

    function phoneChallenge({
        didWrite,
        phoneNumber,
        defaultCallingCode = "1",
        phoneAuth = enabledPhoneAuth,
    }: {
        didWrite: string;
        phoneNumber: string;
        defaultCallingCode?: SupportedCountryCallingCode;
        phoneAuth?: PhoneAuth;
    }) {
        const common = { db, didWrite, phoneAuth, peppers: [TEST_PEPPER] };
        return {
            request: (isRequestingNewCode = false) =>
                authService.authenticateAttempt({
                    ...common,
                    authenticateRequestBody: {
                        phoneNumber,
                        defaultCallingCode,
                        isRequestingNewCode,
                    },
                    minutesBeforeSmsCodeExpiry: 10,
                    throttleSmsSecondsInterval: 5,
                    userAgent: "test-agent",
                    now: currentNow,
                }),
            verify: (code: number) =>
                authService.verifyPhoneOtp({
                    ...common,
                    code,
                    phoneNumber,
                    defaultCallingCode,
                    maxAttempt: 3,
                    sessionLifetimeDays: 90,
                    currentDisplayLanguage: "en",
                    now: currentNow,
                }),
            async read() {
                const [attempt] = await db
                    .select()
                    .from(authAttemptPhoneTable)
                    .where(eq(authAttemptPhoneTable.didWrite, didWrite));
                return attempt;
            },
        };
    }

    function emailChallenge({
        didWrite,
        email,
        axiosReacher,
    }: {
        didWrite: string;
        email: string;
        axiosReacher?: ReturnType<typeof axios.create>;
    }) {
        return {
            request: (isRequestingNewCode = false) =>
                authService.authenticateEmailAttempt({
                    db,
                    didWrite,
                    email,
                    axiosReacher,
                    isRequestingNewCode,
                    minutesBeforeEmailCodeExpiry: 10,
                    throttleEmailSecondsInterval: 5,
                    userAgent: "test-agent",
                    testCode: 0,
                    doUseTestCode: false,
                    now: currentNow,
                }),
            verify: (code: number) =>
                authService.verifyEmailOtp({
                    db,
                    didWrite,
                    email,
                    code,
                    maxAttempt: 3,
                    sessionLifetimeDays: 90,
                    currentDisplayLanguage: "en",
                    now: currentNow,
                }),
            async read() {
                const [attempt] = await db
                    .select()
                    .from(authAttemptEmailTable)
                    .where(eq(authAttemptEmailTable.didWrite, didWrite));
                return attempt;
            },
        };
    }

    function twilio(mode: "enabled" | "login_only" = "enabled") {
        const reserve = vi.fn(() => Promise.resolve(true));
        const canRegister = vi.fn(() => Promise.resolve(true));
        const send = vi.fn(() => Promise.resolve({ status: "pending" }));
        const check = vi.fn(() => Promise.resolve({ status: "approved" }));
        const phoneAuth = {
            ...enabledPhoneAuth,
            mode,
            delivery: {
                type: "twilio",
                serviceSid: "VA-test",
                budget: { reserve, canRegister },
                client: {
                    verify: {
                        v2: {
                            services: () => ({
                                verifications: { create: send },
                                verificationChecks: { create: check },
                            }),
                        },
                    },
                },
            },
        } satisfies PhoneAuth;
        return { phoneAuth, reserve, canRegister, send, check };
    }

    async function registerPhone(phoneNumber: string) {
        const didWrite = "did:test:phone:owner";
        const { userId } = await createGuestDevice(didWrite);
        const owner = phoneChallenge({ didWrite, phoneNumber });
        await owner.request();
        expect(await owner.verify((await owner.read()).code)).toMatchObject({
            success: true,
            userId,
        });
        setCurrentNow("2026-01-01T00:00:06.000Z");
        return userId;
    }

    const ukrainianPhone = {
        phoneNumber: "+380501234567",
        defaultCallingCode: "380",
    } as const;
    const countryAuth = resolveCountryPhoneAuth({
        phoneAuth: enabledPhoneAuth,
        country: parsePhoneNumberFromString(ukrainianPhone.phoneNumber)
            ?.country,
        policy: {
            authenticationCountries: defaultPhoneAuthenticationCountries,
            registrationCountries: defaultPhoneRegistrationCountries,
        },
    });

    it("requires guest review for an existing login-only number and conceals an unknown one", async () => {
        await registerPhone(ukrainianPhone.phoneNumber);
        const loginDid = "did:test:country:login";
        const guest = await createGuestDevice(loginDid);
        const unknownDid = "did:test:country:unknown";
        await createGuestDevice(unknownDid);
        const login = phoneChallenge({
            ...ukrainianPhone,
            didWrite: loginDid,
            phoneAuth: countryAuth,
        });
        const unknown = phoneChallenge({
            ...ukrainianPhone,
            didWrite: unknownDid,
            phoneNumber: "+380501234568",
            phoneAuth: countryAuth,
        });
        expect(await login.request()).toEqual(await unknown.request());
        const real = await login.read();
        const synthetic = await unknown.read();
        expect(real).toMatchObject({ isSynthetic: false, type: "merge" });
        expect(synthetic.isSynthetic).toBe(true);
        expect(await unknown.verify(synthetic.code)).toEqual({
            success: false,
            reason: "wrong_guess",
        });
        const review = await login.verify(real.code);
        expect(review).toMatchObject({
            success: false,
            reason: "guest_review",
        });
        expect(review).toHaveProperty("attemptId", expect.any(String));
        expect(
            await db
                .select({ id: deviceTable.userId })
                .from(deviceTable)
                .where(eq(deviceTable.didWrite, loginDid)),
        ).toEqual([{ id: guest.userId }]);
        expect(await db.select().from(phoneTable)).toHaveLength(1);
    });

    it("does not let an existing email account enroll a new Ukrainian phone", async () => {
        const didWrite = "did:test:country:email-enrollment";
        const { userId } = await createGuestDevice(didWrite);
        await db.insert(emailTable).values({
            userId,
            email: "country-policy@example.com",
            type: "primary",
            emailReachability: null,
        });

        const challenge = phoneChallenge({
            ...ukrainianPhone,
            didWrite,
            phoneAuth: countryAuth,
        });
        expect((await challenge.request()).success).toBe(true);
        const attempt = await challenge.read();
        expect(attempt.isSynthetic).toBe(true);
        expect((await challenge.verify(attempt.code)).success).toBe(false);
        expect(await db.select().from(phoneTable)).toHaveLength(0);
    });

    it("rechecks country restrictions when completing a previously issued registration OTP", async () => {
        const didWrite = "did:test:country:policy-change";
        await createGuestDevice(didWrite);

        const target = { ...ukrainianPhone, didWrite };
        const registration = phoneChallenge(target);
        await registration.request();
        const attempt = await registration.read();
        expect(attempt.isSynthetic).toBe(false);
        expect(
            await phoneChallenge({ ...target, phoneAuth: countryAuth }).verify(
                attempt.code,
            ),
        ).toEqual({ success: false, reason: "phone_registration_unavailable" });
        expect(await db.select().from(phoneTable)).toHaveLength(0);
    });

    it.each(["synthetic", "expired", "exhausted"])(
        "never calls the provider for a %s challenge even when it would approve the code",
        async (state) => {
            const didWrite = "did:test:synthetic:no-provider";
            const phoneNumber = "+14155552683";
            await createGuestDevice(didWrite);

            const { phoneAuth, send, check } = twilio(
                state === "synthetic" ? "login_only" : "enabled",
            );
            const target = { didWrite, phoneNumber };
            await phoneChallenge({
                ...target,
                phoneAuth: state === "synthetic" ? phoneAuth : enabledPhoneAuth,
            }).request();
            if (state === "expired") {
                await db
                    .update(authAttemptPhoneTable)
                    .set({ codeExpiry: currentNow });
            } else if (state === "exhausted") {
                await db
                    .update(authAttemptPhoneTable)
                    .set({ guessAttemptAmount: 3 });
            }
            const [attempt] = await db.select().from(authAttemptPhoneTable);
            expect(attempt.isSynthetic).toBe(state === "synthetic");

            expect(
                await phoneChallenge({ ...target, phoneAuth }).verify(
                    attempt.code,
                ),
            ).toEqual({
                success: false,
                reason: state === "synthetic" ? "wrong_guess" : "expired_code",
            });
            expect(check).not.toHaveBeenCalled();
            expect(send).not.toHaveBeenCalled();
            expect(await db.select().from(phoneTable)).toHaveLength(0);
        },
    );

    it("rechecks the writer budget after provider approval before creating a phone credential", async () => {
        const didWrite = "did:test:country:late-budget-pause";
        await createGuestDevice(didWrite);

        const { phoneAuth, canRegister, check } = twilio();
        check.mockImplementation(() => {
            canRegister.mockResolvedValue(false);
            return Promise.resolve({ status: "approved" });
        });
        const challenge = phoneChallenge({
            didWrite,
            phoneNumber: "+33612345678",
            defaultCallingCode: "33",
            phoneAuth,
        });
        await challenge.request();
        expect(await challenge.verify(123456)).toEqual({
            success: false,
            reason: "phone_registration_unavailable",
        });
        expect(check).toHaveBeenCalledOnce();
        expect(canRegister).toHaveBeenCalledOnce();
        expect(await db.select().from(phoneTable)).toHaveLength(0);
    });

    it.each(["pending", "expired", "max_attempts_reached"])(
        "conceals provider status %s through the entire synthetic and real guess budget",
        async (status) => {
            const phoneNumber = "+14155552678";
            await registerPhone(phoneNumber);
            const { phoneAuth, check } = twilio("login_only");
            check.mockResolvedValue({ status });
            const knownDid = "did:test:status:known";
            const unknownDid = "did:test:status:unknown";
            await createGuestDevice(knownDid);
            await createGuestDevice(unknownDid);
            const real = phoneChallenge({
                didWrite: knownDid,
                phoneNumber,
                phoneAuth,
            });
            const synthetic = phoneChallenge({
                didWrite: unknownDid,
                phoneNumber: "+14155552679",
                phoneAuth,
            });
            expect(await real.request()).toEqual(await synthetic.request());
            for (const reason of [
                "wrong_guess",
                "wrong_guess",
                "too_many_wrong_guess",
                "expired_code",
            ]) {
                const result = await real.verify(123456);
                expect(result).toMatchObject({ success: false, reason });
                expect(await synthetic.verify(123456)).toEqual(result);
            }
            expect(check).toHaveBeenCalledTimes(3);
        },
    );

    function createAxiosReacherSpy() {
        const axiosReacher = axios.create();
        const postSpy = vi.spyOn(axiosReacher, "post").mockResolvedValue({
            data: {
                input: "alice@example.com",
                is_reachable: "safe",
                misc: {
                    is_disposable: false,
                },
            },
            status: 200,
            statusText: "OK",
            headers: {},
            config: {
                headers: new AxiosHeaders(),
            },
        });

        return {
            axiosReacher,
            postSpy,
        };
    }

    const destinations = [
        {
            method: "phone",
            challenge: (didWrite: string) =>
                phoneChallenge({ didWrite, phoneNumber: "+14155552671" }),
            attempts: authAttemptPhoneTable,
            state: otpPhoneDestinationStateTable,
        },
        {
            method: "email",
            challenge: (didWrite: string) =>
                emailChallenge({ didWrite, email: "Alice@example.com" }),
            attempts: authAttemptEmailTable,
            state: otpEmailDestinationStateTable,
        },
    ];

    it.each(destinations)(
        "conceals $method ownership conflicts until proof and consumes the OTP",
        async ({ challenge }) => {
            const didWrite = "did:test:drift";
            const { userId: deviceUserId } = await createGuestDevice(didWrite);
            const otp = challenge(didWrite);
            await otp.request();
            const attempt = await otp.read();
            const conflictingUserId = crypto.randomUUID();
            await db
                .insert(userTable)
                .values({ id: conflictingUserId, username: "conflictinguser" });
            if ("email" in attempt) {
                await db.insert(phoneTable).values({
                    userId: deviceUserId,
                    lastTwoDigits: 11,
                    countryCallingCode: "1",
                    phoneCountryCode: "US",
                    phoneHash: "registered-device-phone-hash",
                    pepperVersion: 0,
                });

                await db.insert(emailTable).values({
                    userId: conflictingUserId,
                    email: "alice@example.com",
                    type: "primary",
                });
            } else {
                await db.insert(emailTable).values({
                    userId: deviceUserId,
                    email: "verified-device@example.com",
                    type: "primary",
                });
                await db.insert(phoneTable).values({
                    userId: conflictingUserId,
                    lastTwoDigits: attempt.lastTwoDigits,
                    countryCallingCode: attempt.countryCallingCode,
                    phoneCountryCode: attempt.phoneCountryCode,
                    phoneHash: attempt.phoneHash,
                    pepperVersion: attempt.pepperVersion,
                });
            }
            setCurrentNow("2026-01-01T00:00:06.000Z");
            expect((await otp.request(true)).success).toBe(true);
            expect(await otp.verify(getWrongCode(attempt.code))).toEqual({
                success: false,
                reason: "wrong_guess",
            });
            expect(await otp.verify(attempt.code)).toEqual({
                success: false,
                reason: "verification_failed",
            });
            expect(await otp.verify(attempt.code)).toEqual({
                success: false,
                reason: "expired_code",
            });
        },
    );

    it("allows only one concurrent verification to claim a phone OTP", async () => {
        const didWrite = "did:test:phone:concurrent";
        await createGuestDevice(didWrite);
        const otp = phoneChallenge({ didWrite, phoneNumber: "+14155552672" });
        await otp.request();
        const { code } = await otp.read();
        expect(await Promise.all([otp.verify(code), otp.verify(code)])).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ success: true }),
                { success: false, reason: "expired_code" },
            ]),
        );
    });

    it.each(destinations)(
        "atomically limits concurrent $method guesses and expires the challenge",
        async ({ method, challenge, state }) => {
            const firstDid = "did:test:guess:1";
            const secondDid = "did:test:guess:2";
            await createGuestDevice(firstDid);
            const { userId } = await createGuestDevice(secondDid);
            const first = challenge(firstDid);
            const second = challenge(secondDid);
            await first.request();
            const { code } = await first.read();
            const wrong = getWrongCode(code);
            const responses = await Promise.all([
                first.verify(wrong),
                first.verify(wrong),
                first.verify(wrong),
            ]);
            expect(
                responses.map((r) => (r.success ? "success" : r.reason)).sort(),
            ).toEqual(["too_many_wrong_guess", "wrong_guess", "wrong_guess"]);
            const failure = responses.find(
                (r) => !r.success && r.reason === "too_many_wrong_guess",
            );
            if (!failure) throw new Error("Missing backoff");
            expect((await first.read()).guessAttemptAmount).toBe(3);
            // Email has a separate, higher destination limit across challenges.
            if (method === "phone") setCurrentNow("2026-01-01T00:00:06.000Z");
            expect(await second.request()).toMatchObject({
                success: false,
                reason: "throttled",
            });
            expect(await first.verify(code)).toEqual({
                success: false,
                reason: "expired_code",
            });
            setCurrentNow(
                new Date(failure.nextCodeSoonestTime.getTime() + 1000),
            );
            expect((await second.request()).success).toBe(true);
            expect(
                await second.verify((await second.read()).code),
            ).toMatchObject({ success: true, userId });
            if (method === "email")
                expect(await db.select().from(emailTable)).toMatchObject([
                    { userId, email: "alice@example.com" },
                ]);
            await expectNoDisplayLanguagePreferences(userId);
            expect(await db.select().from(state)).toMatchObject([
                { consecutiveFailedVerifyAttempts: 0, backoffUntil: null },
            ]);
        },
    );

    it("conceals Twilio exhaustion and atomically applies the same API guess limit", async () => {
        const didWrite = "did:test:phone:twilio-exhausted";
        await createGuestDevice(didWrite);
        const { phoneAuth, check } = twilio();
        const bothStarted = createLatch();
        check.mockImplementation(async () => {
            if (check.mock.calls.length === 2) bothStarted.release();
            await bothStarted.promise;
            return { status: "max_attempts_reached" };
        });
        const otp = phoneChallenge({
            didWrite,
            phoneNumber: "+14155552680",
            phoneAuth,
        });
        await otp.request();
        const wrong = { success: false, reason: "wrong_guess" };
        expect(
            await Promise.all([otp.verify(123456), otp.verify(123456)]),
        ).toEqual([wrong, wrong]);
        expect(await otp.verify(123456)).toMatchObject({
            success: false,
            reason: "too_many_wrong_guess",
        });
        expect(
            await db.select().from(otpPhoneDestinationStateTable),
        ).toMatchObject([{ consecutiveFailedVerifyAttempts: 1 }]);
        expect(await otp.read()).toMatchObject({
            codeExpiry: currentNow,
            guessAttemptAmount: 3,
        });
    });

    it.each(destinations)(
        "atomically reserves concurrent $method sends per destination",
        async ({ challenge, attempts }) => {
            const firstDid = "did:test:reservation:1";
            const secondDid = "did:test:reservation:2";
            await createGuestDevice(firstDid);
            await createGuestDevice(secondDid);
            const responses = await Promise.all([
                challenge(firstDid).request(),
                challenge(secondDid).request(),
            ]);
            expect(responses).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({ success: true }),
                    expect.objectContaining({
                        success: false,
                        reason: "throttled",
                    }),
                ]),
            );
            expect(await db.select().from(attempts)).toHaveLength(1);
        },
    );

    it("canonicalizes phone aliases for allowlisting and verification", async () => {
        const didWrite = "did:test:phone:canonical";
        const phoneAuth = {
            ...enabledPhoneAuth,
            delivery: {
                type: "local",
                testCode: 654321,
                speciallyAuthorizedPhones: ["+14155552678"],
            },
        } satisfies PhoneAuth;
        await createGuestDevice(didWrite);
        await phoneChallenge({
            didWrite,
            phoneAuth,
            phoneNumber: "+1 (415) 555-2678",
        }).request();
        expect(
            await phoneChallenge({
                didWrite,
                phoneAuth,
                phoneNumber: "+1 415 555 2678",
            }).verify(654321),
        ).toMatchObject({ success: true });
    });

    it.each(destinations)(
        "resuming does not reserve a send; resending preserves the $method OTP, expiry and guesses",
        async ({ method, state }) => {
            const didWrite = "did:test:resend";
            await createGuestDevice(didWrite);
            const { axiosReacher, postSpy } = createAxiosReacherSpy();
            const otp =
                method === "email"
                    ? emailChallenge({
                          didWrite,
                          email: "Alice@example.com",
                          axiosReacher,
                      })
                    : phoneChallenge({ didWrite, phoneNumber: "+14155552671" });
            await otp.request();
            if (method === "email") expect(postSpy).toHaveBeenCalledOnce();
            const first = await otp.read();
            expect(await otp.verify(getWrongCode(first.code))).toEqual({
                success: false,
                reason: "wrong_guess",
            });
            const [before] = await db.select().from(state);
            setCurrentNow("2026-01-01T00:00:06.000Z");
            expect((await otp.request()).success).toBe(true);
            expect(await db.select().from(state)).toMatchObject([
                {
                    lastOtpSentAt: before.lastOtpSentAt,
                    updatedAt: before.updatedAt,
                },
            ]);
            expect((await otp.request(true)).success).toBe(true);
            expect(await otp.read()).toMatchObject({
                code: first.code,
                codeExpiry: first.codeExpiry,
                guessAttemptAmount: 1,
                lastOtpSentAt: currentNow,
            });
            if (method === "email") expect(postSpy).toHaveBeenCalledOnce();
        },
    );

    async function waitForBlockedRequest() {
        await vi.waitFor(
            async () => {
                const blocked = await sqlClient`
                    SELECT pid FROM pg_stat_activity
                    WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0
                `;
                expect(blocked.length).toBeGreaterThan(0);
            },
            { timeout: 5000 },
        );
    }

    it.each(["email", "phone"])(
        "upgrades the guest whose first action commits during %s verification",
        async (method) => {
            const didWrite = "did:test:late-guest";
            const challenge =
                method === "phone"
                    ? phoneChallenge({ didWrite, phoneNumber: "+14155552671" })
                    : emailChallenge({
                          didWrite,
                          email: "late@example.org",
                      });
            await challenge.request();
            const { code } = await challenge.read();
            const { userId, verification } = await db.transaction(
                async (tx) => {
                    const userId = await authService.getOrRegisterGuestUserId({
                        db: tx,
                        didWrite,
                        now: currentNow,
                        userAgent: "test-agent",
                        currentDisplayLanguage: "en",
                    });
                    const verification = challenge.verify(code);
                    await waitForBlockedRequest();
                    return { userId, verification };
                },
            );
            expect(await verification).toEqual({
                success: true,
                accountMerged: false,
                userId,
            });
            expect(await db.$count(userTable)).toBe(1);
            const credential = method === "phone" ? phoneTable : emailTable;
            expect(
                await db.$count(credential, eq(credential.userId, userId)),
            ).toBe(1);
        },
    );

    it.each(["first request", "resend", "replacement"])(
        "keeps the winning challenge intact when an email %s finishes late",
        async (operation) => {
            const didWrite = "did:test:late-resend";
            const email = "first@example.org";
            const first = emailChallenge({ didWrite, email });
            const second = emailChallenge({
                didWrite,
                email: "second@example.org",
            });
            await emailChallenge({
                didWrite: operation === "resend" ? didWrite : "did:test:seed",
                email,
            }).request();
            if (operation === "replacement") {
                await emailChallenge({
                    didWrite,
                    email: "original@example.org",
                }).request();
            }
            setCurrentNow("2026-01-01T00:00:06.000Z");
            const { resend, replacement } = await db.transaction(async (tx) => {
                await tx
                    .select()
                    .from(otpEmailDestinationStateTable)
                    .where(eq(otpEmailDestinationStateTable.email, email))
                    .for("update");
                const resend = first.request(true);
                await waitForBlockedRequest();
                expect((await second.request()).success).toBe(true);
                return { resend, replacement: await second.read() };
            });
            expect(await resend).toMatchObject({
                success: false,
                reason: "throttled",
            });
            expect(await second.read()).toEqual(replacement);
            expect((await second.verify(replacement.code)).success).toBe(true);
        },
    );

    it("replaces a live email destination when the address changes", async () => {
        const didWrite = "did:test:email:change";
        await createGuestDevice(didWrite);
        const first = emailChallenge({ didWrite, email: "Alice@example.com" });
        const second = emailChallenge({ didWrite, email: "Bob@example.com" });
        await first.request();
        expect((await first.read()).email).toBe("alice@example.com");
        expect((await second.request()).success).toBe(true);
        expect((await second.read()).email).toBe("bob@example.com");
    });

    it("replaces a live phone destination when the number changes", async () => {
        const didWrite = "did:test:phone:change";
        await createGuestDevice(didWrite);
        const first = phoneChallenge({ didWrite, phoneNumber: "+14155552671" });
        const second = phoneChallenge({
            didWrite,
            phoneNumber: "+14155552672",
        });
        await first.request();
        const { phoneHash } = await first.read();
        expect((await second.request()).success).toBe(true);
        expect((await second.read()).phoneHash).not.toBe(phoneHash);
    });

    it("enforces one email guess budget across rotating DIDs and resets it after success", async () => {
        const email = "rotating@example.com";
        for (let device = 0; device < 5; device++) {
            const didWrite = `did:test:email:rotating:${String(device)}`;
            await createGuestDevice(didWrite);
            const otp = emailChallenge({ didWrite, email });
            expect((await otp.request()).success).toBe(true);
            const wrong = getWrongCode((await otp.read()).code);
            await otp.verify(wrong);
            expect(await otp.verify(wrong)).toMatchObject({
                success: false,
                reason: device === 4 ? "too_many_wrong_guess" : "wrong_guess",
            });
            setCurrentNow(new Date(currentNow.getTime() + 6000));
        }
        const [state] = await db.select().from(otpEmailDestinationStateTable);
        expect(state.consecutiveFailedVerifyAttempts).toBe(1);
        const didWrite = "did:test:email:after-rotation";
        await createGuestDevice(didWrite);
        const next = emailChallenge({ didWrite, email });
        expect(await next.request()).toMatchObject({
            success: false,
            reason: "throttled",
            nextCodeSoonestTime: state.backoffUntil,
        });
        if (!state.backoffUntil) throw new Error("Missing email backoff");
        setCurrentNow(state.backoffUntil);
        expect((await next.request()).success).toBe(true);
        expect((await next.verify((await next.read()).code)).success).toBe(
            true,
        );
        expect(
            await db.select().from(otpEmailDestinationStateTable),
        ).toMatchObject([
            { consecutiveFailedVerifyAttempts: 0, backoffUntil: null },
        ]);
    });

    it("shares the synthetic login-only send window across devices and phone aliases", async () => {
        const [firstDid, secondDid, thirdDid] = [
            "did:test:synthetic:1",
            "did:test:synthetic:2",
            "did:test:synthetic:3",
        ];
        for (const did of [firstDid, secondDid, thirdDid])
            await createGuestDevice(did);
        const phoneNumber = "+14155552673";
        const alias = "+1 (415) 555-2673";
        const first = phoneChallenge({
            didWrite: firstDid,
            phoneNumber,
            phoneAuth: loginOnlyPhoneAuth,
        });
        const challenge = await first.request();
        expect(challenge.success).toBe(true);
        expect((await first.read()).isSynthetic).toBe(true);
        expect(
            await phoneChallenge({
                didWrite: firstDid,
                phoneNumber: alias,
                phoneAuth: loginOnlyPhoneAuth,
            }).request(),
        ).toEqual(challenge);
        setCurrentNow("2026-01-01T00:00:06.000Z");
        const results = await Promise.all([
            phoneChallenge({
                didWrite: secondDid,
                phoneNumber: alias,
                phoneAuth: loginOnlyPhoneAuth,
            }).request(),
            phoneChallenge({
                didWrite: thirdDid,
                phoneNumber,
                phoneAuth: loginOnlyPhoneAuth,
            }).request(),
        ]);
        expect(results).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ success: true }),
                expect.objectContaining({
                    success: false,
                    reason: "throttled",
                }),
            ]),
        );
        expect(await db.select().from(authAttemptPhoneTable)).toHaveLength(2);
        expect(
            await db.select().from(otpPhoneDestinationStateTable),
        ).toHaveLength(1);
    });

    it.each(["blocked number", "restricted account"])(
        "conceals an existing credential with a %s without sending SMS",
        async (restriction) => {
            const phoneNumber = "+14155552680";
            const userId = await registerPhone(phoneNumber);
            const didWrite = "did:test:restricted:caller";
            await createGuestDevice(didWrite);
            const resend = restriction === "blocked number";
            if (resend) {
                const initial = phoneChallenge({
                    didWrite,
                    phoneNumber,
                    phoneAuth: loginOnlyPhoneAuth,
                });
                await initial.request();
                expect((await initial.read()).isSynthetic).toBe(false);
                setCurrentNow("2026-01-01T00:00:12.000Z");
                const [phone] = await db.select().from(phoneTable);
                await db.insert(blockedPhoneNumberTable).values({
                    phoneHash: phone.phoneHash,
                    pepperVersion: phone.pepperVersion,
                    reason: "reviewed incident registration",
                });
            } else {
                await db
                    .update(userTable)
                    .set({
                        authRestrictedAt: currentNow,
                        authRestrictionReason: "operator restriction",
                    })
                    .where(eq(userTable.id, userId));
            }
            const { phoneAuth, reserve, send } = twilio(
                restriction === "blocked number" ? "login_only" : "enabled",
            );
            const challenge = phoneChallenge({
                didWrite,
                phoneNumber,
                phoneAuth,
            });
            expect((await challenge.request(resend)).success).toBe(true);
            expect(await challenge.read()).toMatchObject({
                isSynthetic: true,
                type: "register",
            });
            expect(reserve).not.toHaveBeenCalled();
            expect(send).not.toHaveBeenCalled();
        },
    );

    it("refuses a real Twilio send when the shared SMS budget denies admission", async () => {
        const didWrite = "did:test:phone:budget-exhausted";
        await createGuestDevice(didWrite);
        const { phoneAuth, reserve, send } = twilio();
        reserve.mockResolvedValue(false);
        const otp = phoneChallenge({
            didWrite,
            phoneNumber: "+14155552689",
            phoneAuth,
        });
        expect((await otp.request()).success).toBe(true);
        await vi.waitFor(() => {
            expect(reserve).toHaveBeenCalledWith({
                isRegistration: true,
                country: "US",
            });
        });
        expect(send).not.toHaveBeenCalled();
        expect(await db.select().from(authAttemptPhoneTable)).toHaveLength(1);
    });

    it("refuses to accept an OTP after its number has been blocked", async () => {
        const didWrite = "did:test:phone:blocked-mid-flow";
        await createGuestDevice(didWrite);
        const otp = phoneChallenge({ didWrite, phoneNumber: "+14155552681" });
        await otp.request();
        const attempt = await otp.read();
        await db.insert(blockedPhoneNumberTable).values({
            phoneHash: attempt.phoneHash,
            pepperVersion: attempt.pepperVersion,
            reason: "reviewed incident request",
        });
        expect((await otp.verify(attempt.code)).success).toBe(false);
        expect(await db.select().from(phoneTable)).toHaveLength(0);
    });

    async function reviewedRegistration() {
        const didWrite = "did:test:phone:incident-account";
        const { userId } = await createGuestDevice(didWrite);
        const otp = phoneChallenge({ didWrite, phoneNumber: "+14155552682" });
        await otp.request();
        const attempt = await otp.read();
        const incidentManifest = incidentManifestSchema.parse({
            incidentId: "twilio-2026-07-28",
            reviewedBy: "incident-reviewer",
            entries: [
                {
                    phoneHash: attempt.phoneHash,
                    pepperVersion: attempt.pepperVersion,
                    countryCode: "US",
                    firstSeenAt: currentNow.toISOString(),
                    firstAttemptLogLine: 42,
                    attemptCount: 1,
                    classification: "registered_during_incident",
                    associatedUserId: userId,
                    registrationLogLine: 50,
                    approved: true,
                    restrictAccount: true,
                    reason: "Reviewed incident registration",
                },
            ],
        });

        return {
            didWrite,
            userId,
            otp,
            attempt,
            apply: () =>
                applyReviewedManifest({
                    db,
                    manifest: incidentManifest,
                    now: currentNow,
                }),
        };
    }

    it("imports reviewed registration bans idempotently, revokes sessions, and rejects account access", async () => {
        const { didWrite, userId, otp, attempt, apply } =
            await reviewedRegistration();
        expect((await otp.verify(attempt.code)).success).toBe(true);
        await apply();
        await apply();
        const [restricted] = await db
            .select({ restrictedAt: userTable.authRestrictedAt })
            .from(userTable)
            .where(eq(userTable.id, userId));
        expect(restricted.restrictedAt).not.toBeNull();
        const [device] = await db
            .select({ expiry: deviceTable.sessionExpiry })
            .from(deviceTable)
            .where(eq(deviceTable.didWrite, didWrite));
        expect(device.expiry).toEqual(currentNow);
        expect(await db.select().from(blockedPhoneNumberTable)).toHaveLength(1);
        await expect(
            authUtilService.getDeviceStatus({ db, didWrite, now: currentNow }),
        ).rejects.toMatchObject({ statusCode: 403 });
        await expect(
            authSessionService.startHardAuthSession({
                db,
                userId,
                didWrite: "did:test:phone:incident-new-device",
                transition: { type: "new_device", userAgent: "test-agent" },
                now: currentNow,
                sessionExpiry: SESSION_EXPIRY,
            }),
        ).rejects.toThrow("Cannot start a session for an inactive user");
    }, 30000);

    it("rolls back a phone block when the reviewed account does not own its credential", async () => {
        const { otp, attempt, apply } = await reviewedRegistration();
        await expect(apply()).rejects.toThrow(
            "Reviewed account no longer owns this active phone credential",
        );
        expect(await db.select().from(blockedPhoneNumberTable)).toHaveLength(0);
        expect((await otp.read()).codeExpiry).toEqual(attempt.codeExpiry);
    });

    it("invalidates blocked phone challenges without expiring unrelated challenges", async () => {
        const blockedDid = "did:test:phone:blocked-challenge";
        const allowedDid = "did:test:phone:allowed-challenge";
        await createGuestDevice(blockedDid);
        await createGuestDevice(allowedDid);

        const blocked = phoneChallenge({
            didWrite: blockedDid,
            phoneNumber: "+14155552684",
        });
        const allowed = phoneChallenge({
            didWrite: allowedDid,
            phoneNumber: "+14155552685",
        });
        await blocked.request();
        await allowed.request();
        const blockedAttempt = await blocked.read();
        const manifest = incidentManifestSchema.parse({
            incidentId: "twilio-2026-07-28",
            reviewedBy: "incident-reviewer",
            entries: [
                {
                    phoneHash: blockedAttempt.phoneHash,
                    pepperVersion: blockedAttempt.pepperVersion,
                    countryCode: "US",
                    firstSeenAt: currentNow.toISOString(),
                    firstAttemptLogLine: 42,
                    attemptCount: 1,
                    classification: "attempt_candidate",
                    approved: true,
                    restrictAccount: false,
                    reason: "Reviewed incident request",
                },
            ],
        });
        await applyReviewedManifest({ db, manifest, now: currentNow });

        expect((await blocked.read()).codeExpiry).toEqual(currentNow);
        expect((await allowed.read()).codeExpiry.getTime()).toBeGreaterThan(
            currentNow.getTime(),
        );
    });

    it("does not merge a guest into a restricted account", async () => {
        const { userId: targetUserId } = await createGuestDevice(
            "did:test:restricted:target",
        );
        const { userId: guestUserId } = await createGuestDevice(
            "did:test:restricted:guest",
        );
        await db
            .update(userTable)
            .set({
                authRestrictedAt: currentNow,
                authRestrictionReason: "twilio-2026-07-28",
            })
            .where(eq(userTable.id, targetUserId));

        await expect(
            db.transaction((tx) =>
                mergeGuestIntoVerifiedUser({
                    db: tx,
                    verifiedUserId: targetUserId,
                    guestUserId,
                    now: currentNow,
                }),
            ),
        ).rejects.toThrow("Cannot merge inactive users");
    }, 30000);

    it("rejects phone authentication and verification when disabled", async () => {
        const challenge = phoneChallenge({
            didWrite: "did:test:phone:disabled",
            phoneNumber: "+14155552674",
            phoneAuth: disabledPhoneAuth,
        });
        const denied = { success: false, reason: "phone_auth_unavailable" };
        expect(await challenge.request()).toEqual(denied);
        expect(await challenge.verify(123456)).toEqual(denied);
    });

    it("detaches login-only delivery, conceals provider errors and lets the existing owner log in", async () => {
        const phoneNumber = "+14155552675";
        const userId = await registerPhone(phoneNumber);
        const didWrite = "did:test:phone:existing-login";
        const syntheticDid = "did:test:phone:synthetic-login";
        await createGuestDevice(syntheticDid);
        const { phoneAuth, send, check } = twilio("login_only");
        const deliveryStarted = createLatch();
        const deliveryBlocked = createLatch();
        send.mockImplementation(async () => {
            deliveryStarted.release();
            await deliveryBlocked.promise;
            return { status: "pending" };
        });
        check.mockRejectedValue(
            new Error("Simulated Twilio verification failure"),
        );
        const real = phoneChallenge({ didWrite, phoneNumber, phoneAuth });
        const synthetic = phoneChallenge({
            didWrite: syntheticDid,
            phoneNumber: "+14155552679",
            phoneAuth,
        });
        const login = await phoneChallenge({
            didWrite,
            phoneNumber: "(415) 555-2675",
            phoneAuth,
        }).request();
        expect(login.success).toBe(true);
        await deliveryStarted.promise;
        deliveryBlocked.release();
        expect(await synthetic.request()).toEqual(login);
        expect(await real.request()).toEqual(await synthetic.request());
        expect(send).toHaveBeenCalledOnce();
        const { code } = await real.read();
        const wrong = getWrongCode(code);
        const failure = { success: false, reason: "wrong_guess" };
        expect(
            await Promise.all([real.verify(wrong), synthetic.verify(wrong)]),
        ).toEqual([failure, failure]);
        expect(check).toHaveBeenCalledOnce();
        expect(
            await phoneChallenge({
                didWrite,
                phoneNumber: "+1 415 555 2675",
                phoneAuth: loginOnlyPhoneAuth,
            }).verify(code),
        ).toEqual({ success: true, accountMerged: false, userId });
    }, 30000);

    it("lists and revokes only the account's other active sessions", async () => {
        const currentDid = "did:test:session:current";
        const { userId } = await createGuestDevice(currentDid);
        await db.insert(deviceTable).values([
            {
                didWrite: "did:test:session:other",
                userId,
                userAgent: "private-other-agent",
                sessionExpiry: new Date("2099-01-01T00:00:00.000Z"),
                sessionStartedAt: new Date("2026-01-02T00:00:00.000Z"),
            },
            {
                didWrite: "did:test:session:expired",
                userId,
                userAgent: "private-expired-agent",
                sessionExpiry: new Date("2025-01-01T00:00:00.000Z"),
            },
        ]);
        const otherUser = await createGuestDevice(
            "did:test:session:other-user",
        );

        const sessions = await authSessionService.listActiveSessions({
            db,
            userId,
            currentDidWrite: currentDid,
            now: currentNow,
        });

        if (sessions.type !== "active") {
            throw new Error("Expected the current session to remain active");
        }
        expect(sessions.otherSessions).toHaveLength(1);
        expect(sessions.currentSession.didWrite).toBe(currentDid);
        expect(sessions.otherSessions[0]?.didWrite).toBe(
            "did:test:session:other",
        );
        expect(JSON.stringify(sessions)).not.toContain("private-");
        expect(JSON.stringify(sessions)).not.toContain(otherUser.userId);

        const context = { db, userId, currentDidWrite: currentDid };
        for (const didWrite of [
            currentDid,
            "did:test:session:other-user",
            "did:test:session:expired",
            "did:test:session:unknown",
        ]) {
            expect(
                await authSessionService.revokeSession({
                    ...context,
                    didWrite,
                }),
            ).toBe(0);
        }
        expect(await db.select().from(realtimeEventOutboxTable)).toHaveLength(
            0,
        );
        const [other] = sessions.otherSessions;
        expect(
            await authSessionService.revokeSession({
                ...context,
                didWrite: other.didWrite,
                expectedStartedAt: other.startedAt.toISOString(),
            }),
        ).toBe(1);
        expect(
            await authSessionService.listActiveSessions({
                ...context,
                now: new Date(),
            }),
        ).toMatchObject({ type: "active", otherSessions: [] });
        const [foreign] = await db
            .select()
            .from(deviceTable)
            .where(eq(deviceTable.userId, otherUser.userId));
        expect(foreign.sessionExpiry).toEqual(SESSION_EXPIRY);
        expect(await db.select().from(realtimeEventOutboxTable)).toMatchObject([
            {
                eventType: "auth_state_changed",
                payload: { userIds: [userId], reason: "revoked" },
            },
        ]);
    });

    it("delivers late commits without blocking other outbox writers", async () => {
        await initializeRealtimeDispatch(db);
        const firstInsertStarted = createLatch();
        const allowFirstInsertCommit = createLatch();
        const firstInsert = sqlClient.begin(async (tx) => {
            await tx`
                INSERT INTO "realtime_event_outbox" ("event_type", "payload")
                VALUES ('test_first', '{}'::jsonb)
            `;
            firstInsertStarted.release();
            await allowFirstInsertCommit.promise;
        });
        await firstInsertStarted.promise;
        await sqlClient`
            INSERT INTO "realtime_event_outbox" ("event_type", "payload")
            VALUES ('test_second', '{}'::jsonb)
        `;

        try {
            await expect(fetchDeliveredEventUpperBound(db)).resolves.toBe(1);
            const delivered = await db.select().from(realtimeEventOutboxTable);
            expect(
                delivered.map((row) => ({
                    id: row.id,
                    deliveryId: row.deliveryId,
                })),
            ).toEqual([{ id: 2, deliveryId: 1 }]);
            // A third business transaction can still commit while the first
            // insert is open; allocation order is not used as a replay cursor.
            await db.insert(realtimeEventOutboxTable).values({
                eventType: "test_third",
                payload: {},
            });
        } finally {
            allowFirstInsertCommit.release();
            await firstInsert;
        }
        await expect(fetchDeliveredEventUpperBound(db)).resolves.toBe(3);
        const delivered = await db
            .select()
            .from(realtimeEventOutboxTable)
            .orderBy(realtimeEventOutboxTable.deliveryId);
        expect(
            delivered.map((row) => ({
                id: row.id,
                deliveryId: row.deliveryId,
            })),
        ).toEqual([
            { id: 2, deliveryId: 1 },
            { id: 1, deliveryId: 2 },
            { id: 3, deliveryId: 3 },
        ]);
    });

    it("does not renew a session that expires while waiting for its row lock", async () => {
        const didWrite = "did:test:session:expires-during-refresh";
        await createGuestDevice(didWrite);
        const now = new Date();
        const expiry = new Date(now.getTime() + 500);
        await db
            .update(deviceTable)
            .set({ sessionExpiry: expiry })
            .where(eq(deviceTable.didWrite, didWrite));

        const locked = createLatch();
        const holder = sqlClient.begin(async (tx) => {
            await tx`SELECT 1 FROM device WHERE did_write = ${didWrite} FOR UPDATE`;
            locked.release();
            // Leave the row unchanged: PostgreSQL need not re-evaluate an
            // UPDATE predicate after waiting for a lock without a new version.
            await tx`SELECT pg_sleep_until(${expiry}::timestamptz)`;
        });
        await locked.promise;
        const refreshed = await authSessionService.updateSessionExpiryIfCurrent(
            {
                db,
                didWrite,
                now,
                decision: {
                    type: "update",
                    expectedExpiry: expiry,
                    nextExpiry: SESSION_EXPIRY,
                },
            },
        );
        await holder;
        expect(refreshed).toBeUndefined();
    });

    it.each([false, true])(
        "updates only the observed session expiry (revoked=%s)",
        async (revoked) => {
            const didWrite = "did:test:session:refresh-race";
            await createGuestDevice(didWrite);
            const decision = authSessionService.decideSessionExpiryUpdate({
                now: currentNow,
                currentExpiry: SESSION_EXPIRY,
                refreshThresholdDays: 36500,
                sessionLifetimeDays: 90,
            });
            if (decision.type !== "update") {
                throw new Error("Expected an expiry update decision");
            }

            if (revoked) {
                await db
                    .update(deviceTable)
                    .set({ sessionExpiry: currentNow })
                    .where(eq(deviceTable.didWrite, didWrite));
            }
            const effective =
                await authSessionService.updateSessionExpiryIfCurrent({
                    db,
                    didWrite,
                    now: currentNow,
                    decision,
                });
            expect(effective).toEqual(
                revoked ? undefined : decision.nextExpiry,
            );
            const [device] = await db
                .select()
                .from(deviceTable)
                .where(eq(deviceTable.didWrite, didWrite));
            expect(device.sessionExpiry).toEqual(
                revoked ? currentNow : decision.nextExpiry,
            );
        },
    );

    it.each([
        { type: "credential_upgrade", registered: false },
        { type: "credential_upgrade", registered: true },
        { type: "reauthentication", registered: true },
    ] as const)(
        "revokes only inherited guest sessions on $type (registered=$registered)",
        async ({ type, registered }) => {
            const didWrite = "did:test:session:current";
            const { userId } = await createGuestDevice(didWrite);
            if (registered)
                await db.insert(phoneTable).values({
                    userId,
                    lastTwoDigits: 71,
                    countryCallingCode: "1",
                    phoneHash: "reauthenticated-phone",
                    pepperVersion: 0,
                });
            const [other] = await db
                .insert(deviceTable)
                .values({
                    didWrite: "did:test:session:other",
                    userId,
                    userAgent: "test-agent",
                    sessionExpiry: SESSION_EXPIRY,
                })
                .returning();
            const sessionExpiry = new Date("2026-04-01T00:00:00.000Z");
            await authSessionService.startHardAuthSession({
                db,
                userId,
                didWrite,
                transition: { type },
                now: currentNow,
                sessionExpiry,
            });
            const devices = await db
                .select()
                .from(deviceTable)
                .where(eq(deviceTable.userId, userId));
            expect(
                devices.find((device) => device.didWrite === didWrite),
            ).toMatchObject({ sessionStartedAt: currentNow, sessionExpiry });
            expect(
                devices.find((device) => device.didWrite === other.didWrite),
            ).toMatchObject(
                registered
                    ? {
                          sessionStartedAt: other.sessionStartedAt,
                          sessionExpiry: other.sessionExpiry,
                      }
                    : { sessionExpiry: currentNow },
            );
            expect(
                await db.select().from(realtimeEventOutboxTable),
            ).toMatchObject([
                {
                    payload: {
                        userIds: [userId],
                        reason: registered
                            ? "session_reauthenticated"
                            : "identity_changed",
                    },
                },
            ]);
        },
    );

    it("does not reactivate a registered DID after logout", async () => {
        const didWrite = "did:test:session:retired-reauth";
        const { userId } = await createGuestDevice(didWrite);
        await db.insert(phoneTable).values({
            userId,
            lastTwoDigits: 71,
            countryCallingCode: "1",
            phoneHash: "retired-reauth-phone",
            pepperVersion: 0,
        });
        await db
            .update(deviceTable)
            .set({ sessionExpiry: currentNow })
            .where(eq(deviceTable.didWrite, didWrite));

        await expect(
            authSessionService.startHardAuthSession({
                db,
                userId,
                didWrite,
                transition: { type: "reauthentication" },
                // Verification started before the logout recorded above.
                now: new Date(currentNow.getTime() - 60_000),
                sessionExpiry: new Date("2026-04-01T00:00:00.000Z"),
            }),
        ).rejects.toThrow("Cannot start a session for an inactive device");

        const [device] = await db
            .select({ sessionExpiry: deviceTable.sessionExpiry })
            .from(deviceTable)
            .where(eq(deviceTable.didWrite, didWrite));
        expect(device.sessionExpiry).toEqual(currentNow);
        expect(await db.select().from(realtimeEventOutboxTable)).toHaveLength(
            0,
        );
    });

    it("logout-all ignores historical sessions", async () => {
        const activeDid = "did:test:session:logout-all-active";
        const { userId } = await createGuestDevice(activeDid);
        await db.insert(phoneTable).values({
            userId,
            lastTwoDigits: 71,
            countryCallingCode: "1",
            phoneHash: "logout-all-phone",
            pepperVersion: 0,
        });
        const historicalExpiry = new Date("2025-01-01T00:00:00.000Z");
        await db.insert(deviceTable).values({
            didWrite: "did:test:session:logout-all-historical",
            userId,
            userAgent: "test-agent",
            sessionExpiry: historicalExpiry,
        });

        const operationId = crypto.randomUUID();
        const revoked = await authSessionService.revokeAllSessions({
            db,
            userId,
            currentDidWrite: activeDid,
            operationId,
        });

        expect(revoked).toBe(1);
        for (const [didWrite, id, confirmed] of [
            [activeDid, operationId, true],
            [activeDid, crypto.randomUUID(), false],
            ["did:test:session:logout-all-historical", operationId, false],
        ] as const) {
            expect(
                await authSessionService.readLogoutAllOutcome({
                    db,
                    didWrite,
                    operationId: id,
                }),
            ).toEqual({ confirmed });
        }
        const [historicalDevice] = await db
            .select({ sessionExpiry: deviceTable.sessionExpiry })
            .from(deviceTable)
            .where(
                eq(
                    deviceTable.didWrite,
                    "did:test:session:logout-all-historical",
                ),
            );
        expect(historicalDevice.sessionExpiry).toEqual(historicalExpiry);
        const [revocationEvent] = await db
            .select({ payload: realtimeEventOutboxTable.payload })
            .from(realtimeEventOutboxTable);
        expect(revocationEvent.payload).toEqual({
            userIds: [userId],
            reason: "logout_all",
        });
    });

    it("emits the affected user on logout", async () => {
        const didWrite = "did:test:session:logout-current";
        const { userId } = await createGuestDevice(didWrite);

        expect(
            await authSessionService.revokeCurrentSession({
                db,
                didWrite,
                now: currentNow,
            }),
        ).toBe(1);
        const [revocationEvent] = await db
            .select({ payload: realtimeEventOutboxTable.payload })
            .from(realtimeEventOutboxTable);
        expect(revocationEvent.payload).toEqual({
            userIds: [userId],
            reason: "logout",
        });
    });
});
