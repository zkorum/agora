import { httpErrors } from "@fastify/sensible";
import type { AxiosInstance } from "axios";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { z } from "zod";
import * as authService from "@/service/auth.js";
import {
    listActiveSessions,
    readLogoutAllOutcome,
    revokeAllSessions,
    revokeCurrentSession,
    revokeSession,
} from "@/service/authSession.js";
import { getReaderLoginStatus, readActiveSession } from "@/service/authUtil.js";
import { guestSignIn } from "@/service/guestSignIn.js";
import type { createPhoneTurnstileVerifier } from "@/service/phoneTurnstile.js";
import {
    generateVerificationLink,
    verifyUserStatusAndAuthenticate,
} from "@/service/rarimo.js";
import { confirmSignupUsername, readSignupOutcome } from "@/service/signup.js";
import type { ValkeyRef } from "@/service/valkeyRef.js";
import { Dto } from "@/shared/types/dto.js";
import {
    accountCredentialVerifyRequest,
    accountCredentialVerifyResponse,
    accountPhoneRequest,
    activeSessionResponse,
    authenticate200,
    authenticateEmail200,
    authenticateEmailRequestBody,
    authenticateRequestBody,
    checkLoginStatusResponse,
    guestSignInDecision,
    guestSignInOutcome,
    guestSignInRequest,
    listAuthSessionsResponse,
    logoutAllAuthSessionsResponse,
    logoutAllOperation,
    logoutAllOutcomeResponse,
    logoutAllWithReceiptRequest,
    revokeAuthSessionRequest,
    revokeAuthSessionResponse,
    settingsEmailCodeRequest,
    settingsPhoneCodeRequest,
    signupOutcomeRequest,
    signupOutcomeResponse,
    signupUsernameRequest,
    signupVerifyRequest,
    verifyEmailOtpReqBody,
    verifyOtp200,
    verifyOtpReqBody,
    verifyPhoneOtp200,
    type AuthenticateEmailResponse,
    type AuthenticateEmailRequestBody,
    type AuthenticateRequestBody,
    type AuthenticateResponse,
    type VerifyOtp200,
    type VerifyPhoneOtp200,
} from "@/shared/types/dto-auth.js";
import { nowZeroMs } from "@/shared/util.js";
import { getRequestDisplayLanguage } from "./request.js";
import type { RequestAuthenticator } from "./requestAuthentication.js";

interface AuthOptions {
    db: PostgresJsDatabase;
    auth: Pick<
        RequestAuthenticator,
        | "verifyUcan"
        | "readDevice"
        | "registeredDevice"
        | "requireRegisteredDevice"
        | "requireAuthenticatedUserId"
    >;
    queueValkeyRef: ValkeyRef;
    sessionLifetimeDays: number;
    maxAttempt: number;
    phone: {
        getEffectivePhoneAuth(options: {
            phoneNumber: string;
            forVerification?: boolean;
        }): Promise<authService.PhoneAuth>;
        turnstile: ReturnType<typeof createPhoneTurnstileVerifier> | undefined;
        peppers: string[];
        minutesBeforeSmsCodeExpiry: number;
        throttleSmsSecondsInterval: number;
    };
    email: {
        axiosReacher: AxiosInstance | undefined;
        minutesBeforeEmailCodeExpiry: number;
        throttleEmailSecondsInterval: number;
        doUseTestCode(email: string): boolean;
        testCode: number;
    };
    axiosVerificatorSvc: AxiosInstance;
    baseEventId: string;
}

export const authRoutes: FastifyPluginCallbackZod<AuthOptions> = (
    api,
    {
        db,
        auth,
        queueValkeyRef,
        sessionLifetimeDays,
        maxAttempt,
        phone,
        email,
        axiosVerificatorSvc,
        baseEventId,
    },
    done,
) => {
    api.post(
        "/auth/session",
        {
            schema: {
                security: [{ BearerAuth: [] }, {}],
                response: { 200: activeSessionResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const proof =
                request.headers.authorization === undefined
                    ? undefined
                    : await auth.verifyUcan(request);
            return await readActiveSession({
                db,
                didWrite: proof?.didWrite,
                now: nowZeroMs(),
            });
        },
    );

    api.post(
        "/auth/check-login-status",
        { schema: { response: { 200: checkLoginStatusResponse } } },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { deviceStatus } = await auth.readDevice({ request });
            return { loggedInStatus: getReaderLoginStatus(deviceStatus) };
        },
    );

    // Settings requests must match the signed-in account without extending its session.
    function verifyCodeRequester(
        request: FastifyRequest & {
            body:
                | AuthenticateRequestBody
                | AuthenticateEmailRequestBody
                | z.infer<typeof settingsPhoneCodeRequest>
                | z.infer<typeof settingsEmailCodeRequest>;
        },
    ) {
        return "expectedUserId" in request.body
            ? auth.registeredDevice({
                  request,
                  expectedUserId: request.body.expectedUserId,
                  refreshSession: false,
              })
            : auth.readDevice({ request });
    }

    for (const { path, body } of [
        { path: "/auth/authenticate", body: authenticateRequestBody },
        { path: "/account/phone/request-code", body: settingsPhoneCodeRequest },
    ]) {
        api.post(
            path,
            {
                schema: {
                    body,
                    headers: z.looseObject({
                        "x-turnstile-token": z.string().max(2048).optional(),
                    }),
                    response: { 200: authenticate200 },
                },
            },
            async (request): Promise<AuthenticateResponse> => {
                const { didWrite, deviceStatus } =
                    await verifyCodeRequester(request);
                if (
                    phone.turnstile !== undefined &&
                    !(await phone.turnstile.verify(
                        request.headers["x-turnstile-token"],
                    ))
                ) {
                    throw httpErrors.forbidden("Phone security check failed");
                }
                if (
                    deviceStatus.isLoggedIn &&
                    deviceStatus.credentials.phone !== null
                ) {
                    return { success: false, reason: "already_has_credential" };
                }
                return await authService.authenticateAttempt({
                    db,
                    now: nowZeroMs(),
                    phoneAuth: await phone.getEffectivePhoneAuth({
                        phoneNumber: request.body.phoneNumber,
                    }),
                    authenticateRequestBody: request.body,
                    minutesBeforeSmsCodeExpiry:
                        phone.minutesBeforeSmsCodeExpiry,
                    didWrite,
                    throttleSmsSecondsInterval:
                        phone.throttleSmsSecondsInterval,
                    userAgent:
                        request.headers["user-agent"] ?? "Unknown device",
                    peppers: phone.peppers,
                });
            },
        );
    }

    for (const { path, body } of [
        {
            path: "/auth/email/authenticate",
            body: authenticateEmailRequestBody,
        },
        { path: "/account/email/request-code", body: settingsEmailCodeRequest },
    ]) {
        api.post(
            path,
            { schema: { body, response: { 200: authenticateEmail200 } } },
            async (request): Promise<AuthenticateEmailResponse> => {
                const { didWrite, deviceStatus } =
                    await verifyCodeRequester(request);
                if (
                    deviceStatus.isLoggedIn &&
                    deviceStatus.credentials.email !== null
                ) {
                    return { success: false, reason: "already_has_credential" };
                }
                return await authService.authenticateEmailAttempt({
                    db,
                    now: nowZeroMs(),
                    axiosReacher: email.axiosReacher,
                    email: request.body.email,
                    isRequestingNewCode: request.body.isRequestingNewCode,
                    minutesBeforeEmailCodeExpiry:
                        email.minutesBeforeEmailCodeExpiry,
                    didWrite,
                    throttleEmailSecondsInterval:
                        email.throttleEmailSecondsInterval,
                    doUseTestCode: email.doUseTestCode(request.body.email),
                    testCode: email.testCode,
                    userAgent:
                        request.headers["user-agent"] ?? "Unknown device",
                    headerLanguageCode: getRequestDisplayLanguage(request),
                });
            },
        );
    }

    function verificationOptions({
        request,
        didWrite,
        code,
    }: {
        request: FastifyRequest;
        didWrite: string;
        code: number;
    }) {
        return {
            db,
            didWrite,
            code,
            now: nowZeroMs(),
            maxAttempt,
            sessionLifetimeDays,
            currentDisplayLanguage: getRequestDisplayLanguage(request),
        };
    }

    async function phoneVerificationOptions({
        phoneNumber,
        defaultCallingCode,
    }: z.infer<typeof verifyOtpReqBody>) {
        return {
            phoneNumber,
            defaultCallingCode,
            peppers: phone.peppers,
            phoneAuth: await phone.getEffectivePhoneAuth({
                forVerification: true,
                phoneNumber,
            }),
        };
    }

    api.post(
        "/auth/phone/verify-otp",
        {
            schema: {
                body: verifyOtpReqBody,
                response: { 200: verifyPhoneOtp200 },
            },
        },
        async (request): Promise<VerifyPhoneOtp200> => {
            const { didWrite, deviceStatus } = await auth.readDevice({
                request,
            });
            if (
                deviceStatus.isLoggedIn &&
                deviceStatus.credentials.phone !== null
            ) {
                return { success: false, reason: "already_has_credential" };
            }
            return await authService.verifyPhoneOtp({
                ...verificationOptions({
                    request,
                    didWrite,
                    code: request.body.code,
                }),
                ...(await phoneVerificationOptions(request.body)),
            });
        },
    );

    api.post(
        "/auth/email/verify-otp",
        {
            schema: {
                body: verifyEmailOtpReqBody,
                response: { 200: verifyOtp200 },
            },
        },
        async (request): Promise<VerifyOtp200> => {
            const { didWrite, deviceStatus } = await auth.readDevice({
                request,
            });
            if (
                deviceStatus.isLoggedIn &&
                deviceStatus.credentials.email !== null
            ) {
                return { success: false, reason: "already_has_credential" };
            }
            return await authService.verifyEmailOtp({
                ...verificationOptions({
                    request,
                    didWrite,
                    code: request.body.code,
                }),
                email: request.body.email,
            });
        },
    );

    api.post(
        "/account/credential/verify",
        {
            schema: {
                body: accountCredentialVerifyRequest,
                response: { 200: accountCredentialVerifyResponse },
            },
        },
        async (
            request,
            reply,
        ): Promise<z.infer<typeof accountCredentialVerifyResponse>> => {
            reply.header("Cache-Control", "private, no-store");
            const { body } = request;
            const { didWrite, deviceStatus } = await auth.registeredDevice({
                request,
                expectedUserId: body.expectedUserId,
                refreshSession: false,
            });
            const options = {
                ...verificationOptions({ request, didWrite, code: body.code }),
                attachmentUserId: deviceStatus.userId,
            };
            const result =
                body.method === "email"
                    ? await authService.verifyEmailOtp({
                          ...options,
                          email: body.email,
                      })
                    : await authService.verifyPhoneOtp({
                          ...options,
                          ...(await phoneVerificationOptions(body)),
                      });
            return result.success ? { success: true } : result;
        },
    );

    api.post(
        "/account/phone/match",
        {
            schema: {
                body: accountPhoneRequest,
                response: { 200: z.strictObject({ matches: z.boolean() }) },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { deviceStatus } = await auth.registeredDevice({
                request,
                expectedUserId: request.body.expectedUserId,
            });
            return await authService.accountPhoneMatches({
                db,
                userId: deviceStatus.userId,
                ...request.body,
                peppers: phone.peppers,
            });
        },
    );

    api.post(
        "/auth/signup/verify",
        {
            schema: {
                tags: ["auth"],
                body: signupVerifyRequest,
                response: { 200: verifyPhoneOtp200 },
            },
        },
        async (request, reply): Promise<VerifyPhoneOtp200> => {
            reply.header("Cache-Control", "private, no-store");
            const { didWrite, deviceStatus } = await auth.readDevice({
                request,
            });
            const { body } = request;
            if (
                deviceStatus.isLoggedIn &&
                deviceStatus.credentials[body.method] !== null
            ) {
                return { success: false, reason: "already_has_credential" };
            }
            const options = {
                ...verificationOptions({ request, didWrite, code: body.code }),
                signupAttemptId: body.attemptId,
            };
            if (body.method === "email") {
                return await authService.verifyEmailOtp({
                    ...options,
                    email: body.email,
                });
            }
            return await authService.verifyPhoneOtp({
                ...options,
                ...(await phoneVerificationOptions(body)),
            });
        },
    );

    for (const { path, body } of [
        { path: "/auth/guest/outcome", body: guestSignInRequest },
        { path: "/auth/guest/decide", body: guestSignInDecision },
    ]) {
        api.post(
            path,
            {
                schema: {
                    tags: ["auth"],
                    body,
                    response: { 200: guestSignInOutcome },
                },
            },
            async (request, reply) => {
                reply.header("Cache-Control", "private, no-store");
                const { didWrite } = await auth.verifyUcan(request);
                return await guestSignIn({
                    db,
                    didWrite,
                    attemptId: request.body.attemptId,
                    decision:
                        "action" in request.body ? request.body : undefined,
                    valkeyRef: queueValkeyRef,
                    sessionLifetimeDays,
                });
            },
        );
    }

    api.post(
        "/auth/signup/outcome",
        {
            schema: {
                tags: ["auth"],
                body: signupOutcomeRequest,
                response: { 200: signupOutcomeResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await readSignupOutcome({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            });
        },
    );

    api.post(
        "/auth/signup/username/confirm",
        {
            schema: {
                tags: ["auth"],
                body: signupUsernameRequest,
                response: { 200: signupOutcomeResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await confirmSignupUsername({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            });
        },
    );

    api.post(
        "/auth/sessions/list",
        { schema: { response: { 200: listAuthSessionsResponse } } },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { didWrite, deviceStatus } =
                await auth.requireRegisteredDevice(request);
            const result = await listActiveSessions({
                db,
                userId: deviceStatus.userId,
                currentDidWrite: didWrite,
                now: nowZeroMs(),
            });
            if (result.type === "current_session_revoked") {
                throw httpErrors.unauthorized("Session is no longer active");
            }
            return {
                currentSession: result.currentSession,
                otherSessions: result.otherSessions,
            };
        },
    );

    api.post(
        "/auth/sessions/revoke",
        {
            schema: {
                body: revokeAuthSessionRequest,
                response: { 200: revokeAuthSessionResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { didWrite, deviceStatus } = await auth.registeredDevice({
                request,
                expectedUserId: request.body.expectedUserId,
            });
            return {
                revoked:
                    (await revokeSession({
                        db,
                        userId: deviceStatus.userId,
                        currentDidWrite: didWrite,
                        didWrite: request.body.didWrite,
                        expectedStartedAt: request.body.expectedStartedAt,
                    })) === 1,
            };
        },
    );

    api.post(
        "/auth/sessions/logout-all",
        { schema: { response: { 200: logoutAllAuthSessionsResponse } } },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { didWrite, deviceStatus } = await auth.registeredDevice({
                request,
                refreshSession: false,
            });
            return {
                revokedSessionCount: await revokeAllSessions({
                    db,
                    userId: deviceStatus.userId,
                    currentDidWrite: didWrite,
                }),
            };
        },
    );

    api.post(
        "/auth/sessions/logout-all/confirm",
        {
            schema: {
                tags: ["auth"],
                body: logoutAllWithReceiptRequest,
                response: { 200: logoutAllAuthSessionsResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { didWrite, deviceStatus } = await auth.registeredDevice({
                request,
                expectedUserId: request.body.expectedUserId,
                refreshSession: false,
            });
            return {
                revokedSessionCount: await revokeAllSessions({
                    db,
                    userId: deviceStatus.userId,
                    currentDidWrite: didWrite,
                    operationId: request.body.operationId,
                }),
            };
        },
    );

    api.post(
        "/auth/sessions/logout-all/outcome",
        {
            schema: {
                tags: ["auth"],
                body: logoutAllOperation,
                response: { 200: logoutAllOutcomeResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            // After logout the original key can only check the outcome.
            const { didWrite } = await auth.verifyUcan(request);
            return await readLogoutAllOutcome({
                db,
                didWrite,
                operationId: request.body.operationId,
            });
        },
    );

    api.post("/auth/logout", async (request) => {
        const { didWrite } = await auth.registeredDevice({
            request,
            refreshSession: false,
        });
        await revokeCurrentSession({ db, didWrite, now: nowZeroMs() });
    });

    api.post(
        "/auth/zkp/generate-verification-link",
        {
            schema: {
                body: Dto.generateVerificationLinkRequest,
                response: { 200: Dto.generateVerificationLink200 },
            },
        },
        async (request) => {
            const { didWrite } = await auth.verifyUcan(request);
            return await generateVerificationLink({
                db,
                didWrite,
                axiosVerificatorSvc,
                linkType: request.body.linkType,
                baseEventId,
            });
        },
    );

    api.post(
        "/auth/zkp/verify-user-status-and-authenticate",
        {
            schema: {
                response: { 200: Dto.verifyUserStatusAndAuthenticate200 },
            },
        },
        async (request) => {
            const { didWrite } = await auth.verifyUcan(request);
            return await verifyUserStatusAndAuthenticate({
                db,
                didWrite,
                axiosVerificatorSvc,
                userAgent: request.headers["user-agent"] ?? "Unknown device",
                sessionLifetimeDays,
                currentDisplayLanguage: getRequestDisplayLanguage(request),
            });
        },
    );
    done();
};
