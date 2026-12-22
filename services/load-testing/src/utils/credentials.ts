import { build, encode, rsa } from "@ucans/ucans";
import {
    httpMethodToAbility,
    httpPathnameToResourcePointer,
} from "../../../shared-app-api/src/ucan/ucan.ts";

export const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };

export async function createCredentials({ extractable = false } = {}) {
    const pair = await crypto.subtle.generateKey(
        {
            ...algorithm,
            modulusLength: 2048,
            publicExponent: new Uint8Array([1, 0, 1]),
        },
        extractable,
        ["sign", "verify"],
    );
    return {
        did: rsa.publicKeyToOldDid(
            new Uint8Array(
                await crypto.subtle.exportKey("spki", pair.publicKey),
            ),
        ),
        signingKey: pair.privateKey,
    };
}

export async function buildUcan({
    did,
    signingKey,
    pathname,
    method,
    backendDid,
}: {
    did: string;
    signingKey: CryptoKey;
    pathname: string;
    method: string | undefined;
    backendDid: string;
}): Promise<string> {
    return encode(
        await build({
            issuer: {
                did: () => did,
                jwtAlg: "RS256",
                async sign(message: Uint8Array) {
                    return new Uint8Array(
                        await crypto.subtle.sign(
                            algorithm,
                            signingKey,
                            new Uint8Array(message),
                        ),
                    );
                },
            },
            audience: backendDid,
            lifetimeInSeconds: 30,
            addNonce: true,
            capabilities: [
                {
                    with: httpPathnameToResourcePointer(pathname),
                    can: httpMethodToAbility(method ?? "POST"),
                },
            ],
        }),
    );
}

export function buildAuthorizationHeader(encodedUcan: string) {
    return { Authorization: `Bearer ${encodedUcan}` };
}
