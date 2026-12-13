/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import {
    zodCode,
    zodSupportedCountryCallingCode,
    zodDateTimeFlexible,
    zodUserId,
    zodUsername,
    zodDeviceLoginStatus,
} from "./zod.js";
import { zodEmail } from "./zod-email.js";
import { zodPhoneNumber } from "./zod-phone.js";
import { projectSlugIdSchema } from "./project-links.js";

export const checkLoginStatusResponse = z
    .object({
        loggedInStatus: zodDeviceLoginStatus,
    })
    .strict();

export const activeSessionResponse = z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("visitor") }),
    z.strictObject({ kind: z.literal("guest"), userId: zodUserId }),
    z.strictObject({ kind: z.literal("signed-out") }),
    z.strictObject({ kind: z.literal("signed-in"), userId: zodUserId }),
]);
export type ActiveSession = z.infer<typeof activeSessionResponse>;

export const authSession = z
    .object({
        didWrite: z.string().min(1).max(1000),
        startedAt: zodDateTimeFlexible,
        expiresAt: zodDateTimeFlexible,
    })
    .strict();

export const listAuthSessionsResponse = z
    .object({
        currentSession: authSession,
        otherSessions: z.array(authSession),
    })
    .strict();

export const revokeAuthSessionRequest = z
    .object({
        didWrite: z.string().min(1).max(1000),
        // Legacy Vue targets the device alone.
        expectedStartedAt: z.iso.datetime({ offset: true }).optional(),
        expectedUserId: zodUserId.optional(),
    })
    .strict();

export const revokeAuthSessionResponse = z
    .object({
        revoked: z.boolean(),
    })
    .strict();

export const logoutAllAuthSessionsResponse = z
    .object({
        revokedSessionCount: z.number().int().nonnegative(),
    })
    .strict();

export const logoutAllOperation = z.strictObject({
    operationId: z.uuid(),
});
export const logoutAllWithReceiptRequest = logoutAllOperation.extend({
    expectedUserId: zodUserId,
});
export const logoutAllOutcomeResponse = z.strictObject({
    confirmed: z.boolean(),
});

export const authenticateRequestBody = z
    .object({
        phoneNumber: zodPhoneNumber,
        defaultCallingCode: zodSupportedCountryCallingCode,
        isRequestingNewCode: z.boolean(),
    })
    .strict();

export const verifyOtpReqBody = z.strictObject({
    code: zodCode,
    phoneNumber: zodPhoneNumber,
    defaultCallingCode: zodSupportedCountryCallingCode,
});

const authenticateFailure200 = z.discriminatedUnion("reason", [
    z
        .object({
            success: z.literal(false),
            reason: z.literal("throttled"),
            nextCodeSoonestTime: zodDateTimeFlexible,
        })
        .strict(),
    z
        .object({
            success: z.literal(false),
            reason: z.enum([
                "already_has_credential",
                "invalid_phone_number",
                "restricted_phone_type",
                "phone_auth_unavailable",
            ]),
        })
        .strict(),
]);

export const authenticate200 = z.discriminatedUnion("success", [
    z
        .object({
            success: z.literal(true),
            codeExpiry: zodDateTimeFlexible,
            nextCodeSoonestTime: zodDateTimeFlexible,
        })
        .strict(),
    authenticateFailure200,
]);

const verifyOtpFailureReasons = [
    "expired_code",
    "wrong_guess",
    "already_has_credential",
    "verification_failed",
] as const;

export const guestReviewRequired = z.strictObject({
    success: z.literal(false),
    reason: z.literal("guest_review"),
    attemptId: z.uuid(),
});

export const guestSignInRequest = z.strictObject({ attemptId: z.uuid() });
export const guestSignInDecision = z.discriminatedUnion("action", [
    guestSignInRequest.extend({ action: z.literal("cancel") }),
    guestSignInRequest.extend({
        action: z.enum(["merge", "delete"]),
        review: z.hash("sha256"),
    }),
]);
export const guestSignInOutcome = z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("unavailable") }),
    z.strictObject({ kind: z.literal("settling") }),
    z.strictObject({ kind: z.literal("cancelled") }),
    z.strictObject({
        kind: z.literal("merged"),
        guestUserId: zodUserId,
        userId: zodUserId,
    }),
    z.strictObject({ kind: z.literal("deleted"), userId: zodUserId }),
    z.strictObject({
        kind: z.literal("review"),
        review: z.hash("sha256"),
        counts: z.array(
            z.strictObject({
                category: z.enum([
                    "votes",
                    "statements",
                    "submissions",
                    "gathering",
                    "comparisons",
                    "qv",
                    "surveys",
                ]),
                transfer: z.int().nonnegative(),
                conflict: z.int().nonnegative(),
            }),
        ),
    }),
]);

const verifyOtpFailure200 = z.discriminatedUnion("reason", [
    guestReviewRequired,
    z
        .object({
            success: z.literal(false),
            reason: z.literal("too_many_wrong_guess"),
            nextCodeSoonestTime: zodDateTimeFlexible,
        })
        .strict(),
    z
        .object({
            success: z.literal(false),
            reason: z.enum(verifyOtpFailureReasons),
        })
        .strict(),
]);

const verifyOtpSuccess200 = z
    .object({
        success: z.literal(true),
        accountMerged: z.boolean(),
        userId: zodUserId,
    })
    .strict();

export const verifyOtp200 = z.discriminatedUnion("success", [
    verifyOtpSuccess200,
    verifyOtpFailure200,
]);

const verifyPhoneOtpFailure200 = z.discriminatedUnion("reason", [
    guestReviewRequired,
    z
        .object({
            success: z.literal(false),
            reason: z.literal("too_many_wrong_guess"),
            nextCodeSoonestTime: zodDateTimeFlexible,
        })
        .strict(),
    z
        .object({
            success: z.literal(false),
            reason: z.enum([
                "expired_code",
                "wrong_guess",
                "already_has_credential",
                "verification_failed",
                "phone_auth_unavailable",
                "phone_registration_unavailable",
            ]),
        })
        .strict(),
]);

export const verifyPhoneOtp200 = z.discriminatedUnion("success", [
    verifyOtpSuccess200,
    verifyPhoneOtpFailure200,
]);

export const authenticateEmailRequestBody = z
    .object({
        email: zodEmail,
        isRequestingNewCode: z.boolean(),
    })
    .strict();

export const verifyEmailOtpReqBody = z.strictObject({
    code: zodCode,
    email: zodEmail,
});

export const signupOutcomeRequest = z.strictObject({ attemptId: z.uuid() });
const settingsAccount = { expectedUserId: zodUserId };
export const settingsPhoneCodeRequest =
    authenticateRequestBody.extend(settingsAccount);
export const settingsEmailCodeRequest =
    authenticateEmailRequestBody.extend(settingsAccount);
export const settingsUsernameRequest = z.strictObject({
    ...settingsAccount,
    expectedUsername: z.string(),
    username: zodUsername,
});
export const settingsUsernameResponse = z.strictObject({
    outcome: z.enum(["saved", "taken", "changed"]),
});
export const accountPhoneRequest = verifyOtpReqBody
    .pick({
        phoneNumber: true,
        defaultCallingCode: true,
    })
    .extend({ expectedUserId: zodUserId })
    .strict();
export const accountCredentialVerifyRequest = z.discriminatedUnion("method", [
    verifyEmailOtpReqBody
        .extend({ method: z.literal("email"), expectedUserId: zodUserId })
        .strict(),
    verifyOtpReqBody
        .extend({ method: z.literal("phone"), expectedUserId: zodUserId })
        .strict(),
]);
export const accountCredentialVerifyResponse = z.discriminatedUnion("success", [
    z.strictObject({ success: z.literal(true) }),
    verifyPhoneOtpFailure200,
]);
export const signupUsernameRequest = signupOutcomeRequest.extend({
    username: zodUsername,
});
export const signupVerifyRequest = z.discriminatedUnion("method", [
    verifyEmailOtpReqBody
        .extend({ method: z.literal("email"), ...signupOutcomeRequest.shape })
        .strict(),
    verifyOtpReqBody
        .extend({ method: z.literal("phone"), ...signupOutcomeRequest.shape })
        .strict(),
]);
export const signupOutcomeResponse = z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("no-signup") }),
    z.strictObject({
        kind: z.literal("signup"),
        userId: zodUserId,
        projectManagementSlugId: projectSlugIdSchema,
        usernameConfirmed: z.boolean(),
    }),
]);

const authenticateEmailFailure200 = z.discriminatedUnion("reason", [
    z
        .object({
            success: z.literal(false),
            reason: z.literal("throttled"),
            nextCodeSoonestTime: zodDateTimeFlexible,
        })
        .strict(),
    z
        .object({
            success: z.literal(false),
            reason: z.enum([
                "already_has_credential",
                "unreachable",
                "disposable",
            ]),
        })
        .strict(),
]);

export const authenticateEmail200 = z.discriminatedUnion("success", [
    z
        .object({
            success: z.literal(true),
            codeExpiry: zodDateTimeFlexible,
            nextCodeSoonestTime: zodDateTimeFlexible,
        })
        .strict(),
    authenticateEmailFailure200,
]);

export const isLoggedInResponse = z.discriminatedUnion("isLoggedIn", [
    z.object({ isLoggedIn: z.literal(true), userId: zodUserId }).strict(),
    z
        .object({
            isLoggedIn: z.literal(false),
        })
        .strict(),
]);

export type AuthenticateRequestBody = z.infer<typeof authenticateRequestBody>;
export type VerifyOtpReqBody = z.infer<typeof verifyOtpReqBody>;
export type AuthenticateResponse = z.infer<typeof authenticate200>;
export type VerifyOtp200 = z.infer<typeof verifyOtp200>;
export type VerifyPhoneOtp200 = z.infer<typeof verifyPhoneOtp200>;
export type IsLoggedInResponse = z.infer<typeof isLoggedInResponse>;
export type AuthenticateEmailRequestBody = z.infer<
    typeof authenticateEmailRequestBody
>;
export type VerifyEmailOtpReqBody = z.infer<typeof verifyEmailOtpReqBody>;
export type AuthenticateEmailResponse = z.infer<typeof authenticateEmail200>;
export type AuthSession = z.infer<typeof authSession>;
