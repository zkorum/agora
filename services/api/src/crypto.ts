import * as crypto from "node:crypto";
import { stringToBytes } from "./shared/arrbufs.js";
export { generateRandomSlugId } from "./shared/slugId.js";

export function generateOneTimeCode(): number {
    return crypto.randomInt(0, 999999);
}

export function codeToString(code: number): string {
    return code.toString().padStart(6, "0");
}

interface OtpCodesEqualParams {
    a: number;
    b: number;
}

/**
 * Constant-time comparison for OTP codes.
 * Prevents timing side-channel attacks on code verification.
 */
export function otpCodesEqual({ a, b }: OtpCodesEqualParams): boolean {
    const bufA = Buffer.from(codeToString(a), "utf8");
    const bufB = Buffer.from(codeToString(b), "utf8");
    return crypto.timingSafeEqual(bufA, bufB);
}

export function generateUUID() {
    return crypto.webcrypto.randomUUID();
}

interface HashWithSaltProps {
    value: string;
    salt: Uint8Array;
}

export async function hashWithSalt({
    value,
    salt,
}: HashWithSaltProps): Promise<Uint8Array> {
    // Encode the value as a Uint8Array
    const valueBytes = stringToBytes(value);

    // Concatenate salt and value into a single Uint8Array
    const saltedValue = new Uint8Array(salt.length + valueBytes.length);
    saltedValue.set(salt);
    saltedValue.set(valueBytes, salt.length);

    // Hash the combined salt + value
    const hashBuffer = await crypto.subtle.digest("SHA-256", saltedValue);
    const hash = new Uint8Array(hashBuffer);

    return hash;
}
