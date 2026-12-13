import type { FastifyRequest } from "fastify";
import type { DeviceLoginStatusInternal } from "@/service/authUtil.js";
import { ZodSupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type { DeviceIsKnownTrueLoginStatus } from "@/shared/types/zod.js";

interface KnownDevice {
    didWrite: string;
    deviceStatus: DeviceIsKnownTrueLoginStatus;
}

export interface RequestAuthentication {
    verifyUcan(request: FastifyRequest): Promise<{ didWrite: string }>;
    requireRegisteredDevice(request: FastifyRequest): Promise<KnownDevice>;
    requireGuestOrLoggedIn(request: FastifyRequest): Promise<KnownDevice>;
    getOptionalDeviceStatus(
        request: FastifyRequest,
    ): Promise<DeviceLoginStatusInternal>;
    getOptionalReaderId(request: FastifyRequest): Promise<string | undefined>;
    requireAuthenticatedUserId(request: FastifyRequest): Promise<string>;
}

export function getRequestDisplayLanguage(request: FastifyRequest) {
    const language = ZodSupportedDisplayLanguageCodes.safeParse(
        request.headers["accept-language"],
    );
    return language.success ? language.data : "en";
}
