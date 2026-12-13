import { build, encode } from "@ucans/ucans";
import { fromString } from "uint8arrays/from-string";
import { z } from "zod";
import {
    httpMethodToAbility,
    httpPathnameToResourcePointer,
} from "../../../shared-app-api/src/ucan/ucan.ts";
import type { Plan } from "./plan.ts";

interface Request {
    url: string;
    operation: string;
    authorization?: string;
    body: string;
}
export type Transport = (request: Request) => unknown;
export const lostReply = new Error("Lost reply after write");
export function isSubmission(operation: string) {
    return [
        "vote/cast",
        "conversation/participant/comparisons/change",
        "conversation/participant/gathering/save",
        "prioritization/qv/save",
    ].includes(operation);
}
export const deviceKey = z.object({
    did: z.string().startsWith("did:key:"),
    pkcs8: z.string().min(1),
});
export const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
export type Post = <T>(
    operation: string,
    body: object,
    validator: { parse(input: unknown): T },
    access?: "public",
) => Promise<T>;

export async function participantClient({
    key,
    port,
    transport,
    signed,
}: Pick<Plan, "port"> & {
    key: z.infer<typeof deviceKey>;
    transport: Transport;
    signed?: (elapsed: number) => void;
}): Promise<Post> {
    const signingKey = await crypto.subtle.importKey(
        "pkcs8",
        new Uint8Array(fromString(key.pkcs8, "base64pad")),
        algorithm,
        false,
        ["sign"],
    );
    const issuer = {
        did: () => key.did,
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
    };
    return async (operation, body, validator, access) => {
        const path = `/api/v1/${operation}`;
        const request = {
            url: `http://127.0.0.1:${String(port)}${path}`,
            operation,
            body: JSON.stringify(body),
        };
        if (access === "public")
            return validator.parse(await transport(request));
        const start = Date.now();
        const authorization = `Bearer ${encode(
            await build({
                issuer,
                audience: `did:web:localhost%3A${String(port)}`,
                lifetimeInSeconds: 30,
                addNonce: true,
                capabilities: [
                    {
                        with: httpPathnameToResourcePointer(path),
                        can: httpMethodToAbility("POST"),
                    },
                ],
            }),
        )}`;
        signed?.(Date.now() - start);
        const result = await transport({ ...request, authorization });
        if (result === lostReply) throw lostReply;
        return validator.parse(result);
    };
}
