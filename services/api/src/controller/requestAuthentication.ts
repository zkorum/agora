import { httpErrors } from "@fastify/sensible";
import * as ucans from "@ucans/ucans";
import type { FastifyRequest } from "fastify";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { config, log } from "@/app.js";
import {
    anonymousDeviceStatus,
    type DeviceLoginStatusInternal,
    getPersonalizationUserId,
} from "@/service/authUtil.js";
import { readRequestDevice } from "@/service/authSession.js";
import { bindExpectedActor } from "@/service/expectedActor.js";
import type { UcanReplayGuard } from "@/service/ucanReplayGuard.js";
import {
    httpMethodToAbility,
    httpUrlToResourcePointer,
} from "@/shared-app-api/ucan/ucan.js";
import type { RequestAuthentication } from "./request.js";

type OptionalDevice =
    | { didWrite: string; deviceStatus: DeviceLoginStatusInternal }
    | {
          didWrite: undefined;
          deviceStatus: Extract<DeviceLoginStatusInternal, { isKnown: false }>;
      };

export function createRequestAuthentication({
    db,
    replayGuard,
    serverUrl,
    audience,
}: {
    db: PostgresJsDatabase;
    replayGuard: UcanReplayGuard;
    serverUrl: string;
    audience: string;
}) {
    async function verifyUcan(request: FastifyRequest) {
        const header = request.headers.authorization;
        if (!header?.startsWith("Bearer "))
            throw httpErrors.unauthorized("No UCAN in Bearer token");
        const encodedUcan = header.slice(7);
        const resource = httpUrlToResourcePointer(
            new URL(request.originalUrl, serverUrl),
        );
        let parsed: ReturnType<typeof ucans.parse>;
        try {
            parsed = ucans.parse(encodedUcan);
        } catch {
            throw httpErrors.unauthorized("Invalid UCAN encoding");
        }
        const {
            iss: didWrite,
            exp: expiryUnix,
            fct: facts = [],
        } = parsed.payload;
        const result = await ucans.verify(encodedUcan, {
            audience,
            // These are short-lived, action-specific, single-use capabilities.
            isRevoked: () => Promise.resolve(false),
            requiredCapabilities: [
                {
                    capability: {
                        with: resource,
                        can: httpMethodToAbility(request.method),
                    },
                    rootIssuer: didWrite,
                },
            ],
        });
        if (!result.ok) throw httpErrors.unauthorized("UCAN validation failed");
        if (
            await replayGuard.checkAndMark({
                encodedUcan,
                expiryUnix,
                issuerDid: didWrite,
            })
        ) {
            log.warn(
                { didWrite },
                "[UCAN] Replay attack detected — token already used",
            );
            throw httpErrors.unauthorized("UCAN already used");
        }
        bindExpectedActor({ didWrite, facts });
        return { didWrite, facts };
    }

    async function readDevice({
        request,
        refreshSession = true,
    }: {
        request: FastifyRequest;
        refreshSession?: boolean;
    }) {
        const { didWrite } = await verifyUcan(request);
        const deviceStatus = await readRequestDevice({
            db,
            didWrite,
            refreshSession,
            refreshThresholdDays: config.SESSION_REFRESH_THRESHOLD_DAYS,
            sessionLifetimeDays: config.SESSION_LIFETIME_DAYS,
        });
        return { didWrite, deviceStatus };
    }

    async function optionalDevice(
        request: FastifyRequest,
    ): Promise<OptionalDevice> {
        if (!request.headers.authorization?.startsWith("Bearer ")) {
            return {
                didWrite: undefined,
                deviceStatus: anonymousDeviceStatus(),
            };
        }
        return await readDevice({ request });
    }

    async function registeredDevice({
        request,
        refreshSession,
        expectedUserId,
    }: {
        request: FastifyRequest;
        refreshSession?: boolean;
        expectedUserId?: string;
    }) {
        const { didWrite, deviceStatus } = await readDevice({
            request,
            refreshSession,
        });
        if (
            !deviceStatus.isKnown ||
            !deviceStatus.isRegistered ||
            !deviceStatus.isLoggedIn
        )
            throw httpErrors.unauthorized();
        if (
            expectedUserId !== undefined &&
            expectedUserId !== deviceStatus.userId
        )
            throw httpErrors.forbidden();
        return { didWrite, deviceStatus };
    }

    const requireRegisteredDevice = (request: FastifyRequest) =>
        registeredDevice({ request });
    async function requireGuestOrLoggedIn(request: FastifyRequest) {
        const { didWrite, deviceStatus } = await readDevice({ request });
        if (!deviceStatus.isKnown) throw httpErrors.unauthorized();
        if (deviceStatus.isRegistered && !deviceStatus.isLoggedIn)
            throw httpErrors.forbidden();
        return { didWrite, deviceStatus };
    }
    async function requireAuthenticatedUserId(request: FastifyRequest) {
        return (await requireRegisteredDevice(request)).deviceStatus.userId;
    }
    async function getOptionalDeviceStatus(request: FastifyRequest) {
        return (await optionalDevice(request)).deviceStatus;
    }
    async function getOptionalReaderId(request: FastifyRequest) {
        return getPersonalizationUserId(await getOptionalDeviceStatus(request));
    }
    const auth = {
        verifyUcan,
        requireRegisteredDevice,
        requireGuestOrLoggedIn,
        requireAuthenticatedUserId,
        getOptionalDeviceStatus,
        getOptionalReaderId,
    } satisfies RequestAuthentication;
    return { ...auth, optionalDevice, readDevice, registeredDevice };
}

export type RequestAuthenticator = ReturnType<
    typeof createRequestAuthentication
>;
