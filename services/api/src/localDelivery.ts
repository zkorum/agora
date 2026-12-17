import { createHash, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parsePhoneNumberFromString } from "libphonenumber-js/max";

// Called with the canonical destination before reserving an OTP or writing
// an attempt. Workshops use the reserved example domain and NANP fiction range.
export function isWorkshopDestination(destination: string) {
    return (
        destination.endsWith("@example.org") ||
        /^\+120255501\d{2}$/.test(destination)
    );
}

// Only the source runtime has a local delivery channel. Never log codes,
// including in the durable development logs and CI output.
export function deliverLocalCode({
    destination,
    code,
    expires,
}: {
    destination: string;
    code: number;
    expires: Date;
}) {
    const directory =
        process.env.AGORA_OTP_INBOX ??
        ((process.env.NODE_ENV ?? "development") === "development"
            ? join(homedir(), ".local/state/agora/otp")
            : undefined);
    if (!directory) return;
    const name = createHash("sha256").update(destination).digest("hex");
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const info = lstatSync(directory);
    if (
        !info.isDirectory() ||
        (info.mode & 0o077) !== 0 ||
        info.uid !== process.getuid?.()
    )
        throw new Error(
            "Local OTP directory must be private and owned by this user",
        );
    const temporary = join(directory, randomUUID());
    writeFileSync(temporary, JSON.stringify({ code, expires }), {
        mode: 0o600,
        flag: "wx",
    });
    renameSync(temporary, join(directory, name));
}

export function localPhoneCode({
    phoneNumber,
    delivery,
}: {
    phoneNumber: string;
    delivery: {
        speciallyAuthorizedPhones: readonly string[];
        testCode: number;
    };
}) {
    return delivery.speciallyAuthorizedPhones.some((number) => {
        const parsed = parsePhoneNumberFromString(number);
        return parsed?.isValid() && parsed.number === phoneNumber;
    })
        ? delivery.testCode
        : undefined;
}

export function localEmailCode({
    doUseTestCode,
    testCode,
}: {
    doUseTestCode: boolean;
    testCode: number;
}) {
    return doUseTestCode ? testCode : undefined;
}
