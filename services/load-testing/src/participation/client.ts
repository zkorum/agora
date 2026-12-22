import { fromString } from "uint8arrays/from-string";
import { z } from "zod";
import { algorithm, buildUcan } from "../utils/credentials.ts";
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
        const authorization = `Bearer ${await buildUcan({
            did: key.did,
            signingKey,
            pathname: path,
            method: "POST",
            backendDid: `did:web:localhost%3A${String(port)}`,
        })}`;
        signed?.(Date.now() - start);
        const result = await transport({ ...request, authorization });
        if (result === lostReply) throw lostReply;
        return validator.parse(result);
    };
}
