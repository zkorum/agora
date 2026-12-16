// util service to get data about devices, users, emails, etc
import {
    deviceTable,
    retiredDeviceKeyTable,
    emailTable,
    organizationMembershipTable,
    organizationTable,
    phoneTable,
    userTable,
    zkPassportTable,
} from "@/shared-backend/schema.js";
import { and, eq, isNull } from "drizzle-orm";
import { type PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import type { ActiveSession } from "@/shared/types/dto-auth.js";
import { httpErrors } from "@fastify/sensible";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import type {
    DeviceLoginStatus,
    DeviceLoginStatusExtended,
    ParticipationMode,
} from "@/shared/types/zod.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";

// Internal type extending the API type with sessionExpiry for the isKnown=true case.
// sessionExpiry is internal-only — NOT exposed in the check-login-status API response.
type DeviceStatusKnownWithSession = Extract<
    DeviceLoginStatusExtended,
    { isKnown: true }
> & {
    sessionExpiry: Date;
};
export type DeviceLoginStatusInternal =
    | DeviceStatusKnownWithSession
    | Extract<DeviceLoginStatusExtended, { isKnown: false }>;
import * as authService from "@/service/auth.js";
import { checkExpectedActor } from "./expectedActor.js";

interface SiteRoleParams {
    db: PostgresDatabase;
    userId: string;
}

// Restrictions can take effect after request authentication, including while
// a management operation waits for a lock.
export function activeManagementAccount() {
    return and(
        eq(userTable.isDeleted, false),
        isNull(userTable.authRestrictedAt),
    );
}

export function isActiveRegisteredDeviceStatus(
    deviceStatus: DeviceLoginStatusInternal,
): boolean {
    return (
        deviceStatus.isKnown &&
        deviceStatus.isRegistered &&
        deviceStatus.isLoggedIn
    );
}

export async function isSiteModeratorAccount({
    db,
    userId,
}: SiteRoleParams): Promise<boolean> {
    const accounts = await getPrimaryDatabase(db)
        .select({ isSiteModerator: userTable.isSiteModerator })
        .from(userTable)
        .where(and(eq(userTable.id, userId), activeManagementAccount()));
    return accounts.at(0)?.isSiteModerator ?? false;
}

export async function isSiteOrgAdminAccount({
    db,
    userId,
}: SiteRoleParams): Promise<boolean> {
    const accounts = await getPrimaryDatabase(db)
        .select({ isSiteOrgAdmin: userTable.isSiteOrgAdmin })
        .from(userTable)
        .where(and(eq(userTable.id, userId), activeManagementAccount()));
    return accounts.at(0)?.isSiteOrgAdmin ?? false;
}

interface GetOrRegisterUserIdFromDeviceStatusProps {
    db: PostgresDatabase;
    didWrite: string;
    participationMode: ParticipationMode;
    userAgent: string;
    now: Date;
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
}

export async function getOrRegisterUserIdFromDeviceStatus({
    db,
    didWrite,
    participationMode,
    userAgent,
    now,
    currentDisplayLanguage,
}: GetOrRegisterUserIdFromDeviceStatusProps): Promise<string> {
    const deviceStatus = await getDeviceStatus({
        db,
        didWrite,
        now,
    });
    // For non-guest modes, the user must be registered and logged in.
    // The specific verification check (strong/email) is done separately
    // in voting.ts and comment.ts.
    if (participationMode !== "guest") {
        if (!deviceStatus.isKnown) {
            throw httpErrors.unauthorized("Device is unknown");
        } else if (!deviceStatus.isRegistered) {
            throw httpErrors.unauthorized(
                "Device is not registered with a verified user",
            );
        } else if (!deviceStatus.isLoggedIn) {
            throw httpErrors.unauthorized("Device is not logged in");
        }
        return deviceStatus.userId;
    }
    if (deviceStatus.isKnown) {
        if (deviceStatus.isRegistered && !deviceStatus.isLoggedIn) {
            throw httpErrors.unauthorized(
                "Registered device must be logged-in to add or delete content to their account",
            );
        }
        return deviceStatus.userId;
    }
    return await db.transaction(async (tx) => {
        // save device and associate it with a brand new unverified user -- unless the device is already known
        const { userId } = await authService.createGuestUser({
            db: tx,
            didWrite,
            now,
            userAgent,
            currentDisplayLanguage,
        });
        return userId;
    });
}

interface IsUserPartOfOrganizationProps {
    db: PostgresDatabase;
    userId: string;
    organizationName: string;
}

export async function isUserPartOfOrganization({
    db,
    userId,
    organizationName,
}: IsUserPartOfOrganizationProps): Promise<number | undefined> {
    const result = await db
        .select({ organizationId: organizationTable.id })
        .from(userTable)
        .innerJoin(
            organizationMembershipTable,
            and(
                eq(userTable.id, organizationMembershipTable.userId),
                isNull(organizationMembershipTable.deletedAt),
            ),
        )
        .innerJoin(
            organizationTable,
            eq(
                organizationTable.id,
                organizationMembershipTable.organizationId,
            ),
        )
        .where(
            and(
                eq(userTable.id, userId),
                eq(organizationTable.slug, organizationName),
                isNull(organizationTable.deletedAt),
            ),
        );
    if (result.length === 0) {
        return undefined;
    }
    return result[0].organizationId;
}

export async function isCurrentOrganizationMember({
    db,
    userId,
    organizationSlug,
}: {
    db: PostgresDatabase;
    userId: string;
    organizationSlug: string;
}): Promise<boolean> {
    // A single read on the primary sees committed membership revocations.
    return (
        (await isUserPartOfOrganization({
            db: getPrimaryDatabase(db),
            userId,
            organizationName: organizationSlug,
        })) !== undefined
    );
}

interface GetDeviceStatusParams {
    db: PostgresDatabase;
    didWrite: string;
    now: Date;
}

/**
 * Get device authentication status
 *
 * AUTHENTICATION TAXONOMY:
 * - Unknown device: No record in database (isKnown: false)
 * - Guest (soft login): Device exists, user has NO strong credentials
 *   - Can be "logged in" with sessionExpiry, but isLoggedIn returns false for guests
 * - Registered (hard verification): User has phone, Rarimo, or email credentials (isRegistered: true)
 *   - Only registered users can be "logged in" (isLoggedIn: true)
 *
 * CREDENTIAL HIERARCHY:
 * - Strong credentials (phone/Rarimo/email): Checked by this function, grant isRegistered: true
 *
 * DELETED USER HANDLING:
 * - Deleted or retired keys cannot authenticate or create another guest.
 */
export async function getDeviceStatus(
    params: GetDeviceStatusParams,
): Promise<DeviceLoginStatusInternal> {
    const status = await readDeviceStatus(params);
    if (status === "retired")
        throw httpErrors.unauthorized("Device key has been retired");
    return status;
}

export function anonymousDeviceStatus(): Extract<
    DeviceLoginStatusInternal,
    { isKnown: false }
> {
    return {
        isKnown: false,
        isLoggedIn: false,
        isRegistered: false,
        credentials: { email: null, phone: null, rarimo: null },
    };
}

async function readDeviceStatus({
    db,
    didWrite,
    now,
}: GetDeviceStatusParams): Promise<DeviceLoginStatusInternal | "retired"> {
    const resultDevice = await getPrimaryDatabase(db)
        .select({
            sessionExpiry: deviceTable.sessionExpiry,
            phoneTableId: phoneTable.id,
            phoneLastTwoDigits: phoneTable.lastTwoDigits,
            phoneCountryCallingCode: phoneTable.countryCallingCode,
            zkPassportTableId: zkPassportTable.id,
            zkPassportCitizenship: zkPassportTable.citizenship,
            zkPassportSex: zkPassportTable.sex,
            emailTableId: emailTable.id,
            email: emailTable.email,
            userId: deviceTable.userId,
            isDeleted: userTable.isDeleted,
            retiredKey: retiredDeviceKeyTable.didWrite,
            authRestrictedAt: userTable.authRestrictedAt,
        })
        .from(deviceTable)
        .innerJoin(userTable, eq(deviceTable.userId, userTable.id))
        .leftJoin(
            retiredDeviceKeyTable,
            eq(retiredDeviceKeyTable.didWrite, deviceTable.didWrite),
        )
        .leftJoin(
            zkPassportTable,
            and(
                eq(zkPassportTable.userId, deviceTable.userId),
                eq(zkPassportTable.isDeleted, false),
            ),
        )
        .leftJoin(
            phoneTable,
            and(
                eq(phoneTable.userId, deviceTable.userId),
                eq(phoneTable.isDeleted, false),
            ),
        )
        .leftJoin(
            emailTable,
            and(
                eq(emailTable.userId, deviceTable.userId),
                eq(emailTable.isDeleted, false),
            ),
        )
        .where(eq(deviceTable.didWrite, didWrite));

    checkExpectedActor({ didWrite, userId: resultDevice.at(0)?.userId });
    if (resultDevice.length === 0) {
        const retired = await getPrimaryDatabase(db)
            .select({ didWrite: retiredDeviceKeyTable.didWrite })
            .from(retiredDeviceKeyTable)
            .where(eq(retiredDeviceKeyTable.didWrite, didWrite))
            .limit(1);
        if (retired.length > 0) return "retired";
        return anonymousDeviceStatus();
    }

    const device = resultDevice[0];
    if (device.retiredKey !== null || device.isDeleted) return "retired";

    if (device.authRestrictedAt !== null) {
        throw httpErrors.forbidden("Account access unavailable");
    }

    const sessionExpiry = device.sessionExpiry;
    const isLoggedIn = sessionExpiry.getTime() > now.getTime();
    // isRegistered: true if user has phone, Rarimo, or email (strong credentials)
    const isRegistered =
        device.phoneTableId !== null ||
        device.zkPassportTableId !== null ||
        device.emailTableId !== null;

    const credentials = {
        email: device.email,
        phone:
            device.phoneLastTwoDigits !== null &&
            device.phoneCountryCallingCode !== null
                ? {
                      lastTwoDigits: device.phoneLastTwoDigits,
                      countryCallingCode: device.phoneCountryCallingCode,
                  }
                : null,
        // TODO: handle more gracefully when nullifier exists but citizenship/sex is missing.
        // We should return whatever fields we have (partial data), and only allow
        // the user to click on "ID Verified" when info beyond the nullifier is present.
        rarimo:
            device.zkPassportCitizenship !== null &&
            device.zkPassportSex !== null
                ? {
                      citizenship: device.zkPassportCitizenship,
                      sex: device.zkPassportSex,
                  }
                : null,
    };

    // Device is known (not deleted)
    return {
        isKnown: true,
        isLoggedIn: isRegistered && isLoggedIn,
        isRegistered: isRegistered,
        userId: device.userId,
        credentials,
        sessionExpiry,
    };
}

export async function readActiveSession({
    db,
    didWrite,
    now,
}: Omit<GetDeviceStatusParams, "didWrite"> & {
    didWrite: string | undefined;
}): Promise<ActiveSession> {
    if (didWrite === undefined) return { kind: "visitor" };
    const status = await readDeviceStatus({ db, didWrite, now });
    // The browser replaces signed-out keys before signing in again.
    if (status === "retired") return { kind: "signed-out" };
    if (!status.isKnown) return { kind: "visitor" };
    if (!status.isRegistered) return { kind: "guest", userId: status.userId };
    if (!status.isLoggedIn) return { kind: "signed-out" };
    return { kind: "signed-in", userId: status.userId };
}

// Revocation ends the session but keeps the device linked to the account.
// Only guests can personalize reads without a registered session.
function getReaderDevice(status: DeviceLoginStatusInternal) {
    if (!status.isKnown || (status.isRegistered && !status.isLoggedIn))
        return undefined;
    return status;
}

export function getPersonalizationUserId(status: DeviceLoginStatusInternal) {
    return getReaderDevice(status)?.userId;
}

export function getReaderLoginStatus(
    status: DeviceLoginStatusInternal,
): DeviceLoginStatus {
    const reader = getReaderDevice(status);
    return reader === undefined
        ? anonymousDeviceStatus()
        : projectKnownDeviceLoginStatus(reader);
}

/** Project an authorized identity without exposing the internal session expiry. */
export function projectKnownDeviceLoginStatus(
    status: DeviceStatusKnownWithSession,
) {
    return {
        isKnown: true as const,
        userId: status.userId,
        isRegistered: status.isRegistered,
        isLoggedIn: status.isLoggedIn,
        credentials: status.credentials,
    };
}

interface HasStrongVerificationParams {
    db: PostgresDatabase;
    userId: string;
}

/**
 * Checks if user has "strong verification" credentials (phone or Rarimo passport).
 * Email-only users do NOT qualify.
 */
export async function hasStrongVerification({
    db,
    userId,
}: HasStrongVerificationParams): Promise<boolean> {
    const result = await db
        .select({
            phoneId: phoneTable.id,
            zkPassportId: zkPassportTable.id,
        })
        .from(userTable)
        .leftJoin(
            phoneTable,
            and(
                eq(phoneTable.userId, userTable.id),
                eq(phoneTable.isDeleted, false),
            ),
        )
        .leftJoin(
            zkPassportTable,
            and(
                eq(zkPassportTable.userId, userTable.id),
                eq(zkPassportTable.isDeleted, false),
            ),
        )
        .where(eq(userTable.id, userId));

    if (result.length === 0) {
        return false;
    }
    return result[0].phoneId !== null || result[0].zkPassportId !== null;
}

interface HasEmailVerificationParams {
    db: PostgresDatabase;
    userId: string;
}

/**
 * Checks if user has email verification credentials.
 * Phone/Rarimo alone do NOT count — this specifically checks for email.
 */
export async function hasEmailVerification({
    db,
    userId,
}: HasEmailVerificationParams): Promise<boolean> {
    const result = await db
        .select({
            emailId: emailTable.id,
        })
        .from(userTable)
        .leftJoin(
            emailTable,
            and(
                eq(emailTable.userId, userTable.id),
                eq(emailTable.isDeleted, false),
            ),
        )
        .where(eq(userTable.id, userId));

    if (result.length === 0) {
        return false;
    }
    return result[0].emailId !== null;
}
