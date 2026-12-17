// This file, along with the integration of the Rarimo protocol into Agora, was originally developed with funding from the European Union’s Horizon Europe 2020 research and innovation program, as part of the NGI SARGASSO project under grant agreement No. 101092887.

import { deviceTable, zkPassportTable } from "@/shared-backend/schema.js";
import type {
    GenerateVerificationLink200,
    VerifyUserStatusAndAuthenticate200,
} from "@/shared/types/dto.js";
import {
    type LinkType,
    zodZKProof,
    zodStatusResponse,
} from "@/shared/types/zod.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import { type AxiosInstance } from "axios";
import { type PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import { and, eq } from "drizzle-orm";
import { nowZeroMs } from "@/shared/util.js";
import {
    getZKPAuthenticationType,
    startVerifiedSession,
} from "@/service/auth.js";
import { z } from "zod";
import * as authUtilService from "@/service/authUtil.js";
import { log } from "@/app.js";
import { beginGuestSignIn } from "./guestSignIn.js";
import { ensureAddEmailSecurityNotification } from "./notification.js";
import { httpErrors } from "@fastify/sensible";
import { isUserLoggedIn } from "@/shared-backend/util.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";

interface GenerateVerificationLinkProps {
    db: PostgresDatabase;
    didWrite: string;
    axiosVerificatorSvc: AxiosInstance;
    baseEventId: string;
    linkType: LinkType;
}

const verificationLinkResponse = z.object({
    data: z.object({
        attributes: z.object({ get_proof_params: z.string().min(1) }),
    }),
});

const proofResponse = z.object({
    data: z.object({ attributes: z.object({ proof: zodZKProof }) }),
});

interface GetUserProofProps {
    didWrite: string;
    axiosVerificatorSvc: AxiosInstance;
}

interface GetUserProofReturn {
    nationality: string;
    nullifier: string;
    sex: string;
}

interface VerifyUserStatusProps {
    db: PostgresDatabase;
    didWrite: string;
    axiosVerificatorSvc: AxiosInstance;
    userAgent: string;
    sessionLifetimeDays: number;
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
}

async function hasActivePassportSession({
    db,
    didWrite,
    now,
}: {
    db: PostgresDatabase;
    didWrite: string;
    now: Date;
}): Promise<boolean> {
    const result = await db
        .select({
            sessionExpiry: deviceTable.sessionExpiry,
        })
        .from(deviceTable)
        .innerJoin(
            zkPassportTable,
            and(
                eq(deviceTable.userId, zkPassportTable.userId),
                eq(zkPassportTable.isDeleted, false),
            ),
        )
        .where(eq(deviceTable.didWrite, didWrite));

    return result.some(({ sessionExpiry }) =>
        isUserLoggedIn({ now, sessionExpiry }),
    );
}

export async function generateVerificationLink({
    db,
    didWrite,
    axiosVerificatorSvc,
    baseEventId,
    linkType,
}: GenerateVerificationLinkProps): Promise<GenerateVerificationLink200> {
    const now = nowZeroMs();
    if (await hasActivePassportSession({ db, didWrite, now })) {
        return { success: false, reason: "already_has_credential" };
    }
    const getVerificationLinkUrl =
        "/integrations/verificator-svc/private/verification-link";
    const body = {
        data: {
            id: didWrite,
            type: "user",
            attributes: {
                age_lower_bound: 16,
                uniqueness: true,
                nationality_check: true,
                event_id: baseEventId,
                sex: true,
            },
        },
    };
    const response = await axiosVerificatorSvc.post<unknown>(
        getVerificationLinkUrl,
        body,
        {
            headers: {
                "Content-Type": "application/json",
            },
        },
    );
    const protocolType =
        linkType === "deep" ? "rarime://" : "https://app.rarime.com/";
    const { data } = verificationLinkResponse.parse(response.data);
    return {
        success: true,
        verificationLink: `${protocolType}external?type=proof-request&proof_params_url=${data.attributes.get_proof_params}`,
    };
}

function decodeTextSignal(signal: string): string {
    return Buffer.from(BigInt(signal).toString(16), "hex").toString("utf8");
}

async function getUserProof({
    didWrite,
    axiosVerificatorSvc,
}: GetUserProofProps): Promise<GetUserProofReturn> {
    const getUserProofUrl = `/integrations/verificator-svc/private/proof/${didWrite}`;
    const response = await axiosVerificatorSvc.get<unknown>(getUserProofUrl);
    const validationResult = proofResponse.safeParse(response.data);
    if (!validationResult.success) {
        log.error(
            { error: validationResult.error, didWrite },
            "[Rarimo] Invalid proof structure from verification service",
        );
        throw httpErrors.badRequest(
            "Invalid proof data received from verification service",
        );
    }

    // zodZKProof requires the eight public signals of the Rarimo query circuit.
    // https://github.com/rarimo/passport-zk-circuits#query-circuit-public-signals
    const pubSignals = validationResult.data.data.attributes.proof.pub_signals;
    return {
        nationality: decodeTextSignal(pubSignals[6]),
        nullifier: BigInt(pubSignals[0]).toString(16),
        sex: decodeTextSignal(pubSignals[7]),
    };
}

export async function verifyUserStatusAndAuthenticate({
    db,
    didWrite,
    axiosVerificatorSvc,
    userAgent,
    sessionLifetimeDays,
    currentDisplayLanguage,
}: VerifyUserStatusProps): Promise<VerifyUserStatusAndAuthenticate200> {
    const now = nowZeroMs();
    const primaryDb = getPrimaryDatabase(db);
    if (await hasActivePassportSession({ db: primaryDb, didWrite, now })) {
        return { success: false, reason: "already_has_credential" };
    }
    const verifyUserStatusUrl = `/integrations/verificator-svc/private/verification-status/${didWrite}`;
    const response =
        await axiosVerificatorSvc.get<unknown>(verifyUserStatusUrl);

    // Validate status response structure with Zod before processing
    const validationResult = zodStatusResponse.safeParse(response.data);
    if (!validationResult.success) {
        log.error(
            { error: validationResult.error, didWrite },
            "[Rarimo] Invalid status response from verification service",
        );
        throw httpErrors.badRequest(
            "Invalid status data received from verification service",
        );
    }

    const rarimoStatus = validationResult.data.data.attributes.status;
    if (rarimoStatus !== "verified") {
        return {
            success: true,
            rarimoStatus,
        };
    }
    // retrieve the user attributes
    const { nationality, sex, nullifier } = await getUserProof({
        didWrite,
        axiosVerificatorSvc,
    });
    const deviceStatus = await authUtilService.getDeviceStatus({
        db: primaryDb,
        didWrite,
        now,
    });
    const authResult = await getZKPAuthenticationType({
        db: primaryDb,
        nullifier,
        deviceStatus,
    });
    if (authResult.type === "associated_with_another_user") {
        return { success: false, reason: "associated_with_another_user" };
    }
    if (authResult.type === "merge")
        return await primaryDb.transaction(
            async (tx) =>
                await beginGuestSignIn({
                    db: tx,
                    didWrite,
                    guestUserId: authResult.fromUserId,
                    userId: authResult.toUserId,
                    proof: { method: "passport", nullifier },
                    now,
                }),
        );

    // Prevent duplicate credential: if auth type is "register", check user doesn't already
    // have an active Rarimo passport before proceeding with the transaction
    if (authResult.type === "register") {
        const existingPassport = await primaryDb
            .select({ id: zkPassportTable.id })
            .from(zkPassportTable)
            .where(
                and(
                    eq(zkPassportTable.userId, authResult.userId),
                    eq(zkPassportTable.isDeleted, false),
                ),
            )
            .limit(1);
        if (existingPassport.length > 0) {
            log.warn(
                { userId: authResult.userId },
                "[Rarimo] User already has an active Rarimo credential",
            );
            return { success: false, reason: "already_has_credential" };
        }
    }

    const { type, userId } = authResult;
    await primaryDb.transaction(async (tx) => {
        if (type === "register") {
            log.info("Register with ZKP");
        } else if (type === "login_new_device") {
            log.info("Logging-in new device with ZKP");
        } else {
            log.info("Logging-in known device with ZKP");
        }
        await startVerifiedSession({
            db: tx,
            type,
            didWrite,
            userId,
            userAgent,
            now,
            sessionLifetimeDays,
            currentDisplayLanguage,
        });
        if (type === "register") {
            await tx.insert(zkPassportTable).values({
                userId,
                citizenship: nationality,
                nullifier,
                sex,
            });
        }
        await ensureAddEmailSecurityNotification({ db: tx, userId });
    });

    return {
        success: true,
        rarimoStatus,
        accountMerged: false,
        userId,
    };
}
