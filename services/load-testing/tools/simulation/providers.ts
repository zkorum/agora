import { createServer } from "node:http";
import { z } from "zod";

// Keep provider requests on loopback. The API still runs its normal Reacher
// client, media authorization, image processing and AWS SDK serialization.
export async function providers() {
    const objects = new Map<string, Buffer>();
    let bytes = 0;
    const server = createServer((request, response) => {
        const path = request.url?.split("?")[0] ?? "";
        const email = request.method === "POST" && path === "/v0/check_email";
        const media = path.startsWith("/agora-workshop-media/");
        function finish(status: number, body?: string | Buffer) {
            response.writeHead(status);
            return response.end(body);
        }
        if (!email && !media) return finish(404);
        if (media && request.method === "GET") {
            const object = objects.get(path);
            return object ? finish(200, object) : finish(404);
        }
        if (media && request.method !== "PUT") return finish(405);
        const chunks: Buffer[] = [];
        let length = 0;
        const limit = email ? 4096 : 16 * 1024 * 1024;
        request.on("data", (chunk: Buffer) => {
            length += chunk.length;
            if (length <= limit) chunks.push(chunk);
        });
        request.on("end", () => {
            if (length > limit) return finish(413);
            const body = Buffer.concat(chunks);
            if (media) {
                const next = bytes + length - (objects.get(path)?.length ?? 0);
                if (next > 128 * 1024 * 1024) return finish(507);
                objects.set(path, body);
                bytes = next;
                return finish(200);
            }
            try {
                const { to_email: input } = z
                    .object({ to_email: z.string() })
                    .parse(JSON.parse(body.toString()));
                if (input === "outage@example.org") return finish(503);
                response.setHeader("Content-Type", "application/json");
                return finish(
                    200,
                    JSON.stringify({
                        input,
                        is_reachable:
                            input === "unreachable@example.org"
                                ? "invalid"
                                : "safe",
                        misc: {
                            is_disposable: input === "disposable@example.org",
                        },
                    }),
                );
            } catch {
                return finish(400);
            }
        });
    });
    await new Promise<void>((ready, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", ready);
    });
    const address = server.address();
    if (!address || typeof address === "string")
        throw new Error("Missing provider address");
    const endpoint = `http://127.0.0.1:${String(address.port)}`;
    return {
        endpoint,
        stop() {
            server.close();
            server.closeAllConnections();
            objects.clear();
        },
    };
}
