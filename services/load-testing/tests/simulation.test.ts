import assert from "node:assert/strict";
import { createServer } from "node:http";
import { rm } from "node:fs/promises";
import { test } from "node:test";
import { assertInstance, stack } from "../tools/simulation/stack.ts";
import { localOrigin } from "../src/utils/localOrigin.ts";

void test("legacy workloads cannot select a remote or disguised origin", () => {
    for (const origin of [
        "https://agoracitizen.app:443",
        "http://127.0.0.1:8084@remote.example",
        "http://localhost.example:443",
        "http://localhost:5173/redirect",
        "http://[::1]:65536",
    ])
        assert.equal(localOrigin.safeParse(origin).success, false);
    assert.equal(
        localOrigin.parse("http://127.0.0.1:8084/"),
        "http://127.0.0.1:8084",
    );
});

void test("refuse a remote Docker context before starting the workshop", async (t) => {
    const previous = process.env.DOCKER_HOST;
    const runtime = stack("docker");
    t.after(async () => {
        if (previous === undefined) delete process.env.DOCKER_HOST;
        else process.env.DOCKER_HOST = previous;
        await runtime.stop();
        await rm(runtime.directory, { recursive: true, force: true });
    });
    process.env.DOCKER_HOST = "ssh://example.invalid";
    await assert.rejects(
        runtime.start({ app: false, translation: "off", descriptions: "off" }),
        /local Unix socket/,
    );
});

void test("a reused local port and redirects cannot authorize a simulation", async () => {
    let redirected = false;
    let mode = "foreign";
    const server = createServer((request, response) => {
        if (request.url === "/other") redirected = true;
        if (mode === "redirect") {
            response.writeHead(307, { location: "/other" });
        } else {
            response.setHeader("X-Agora-Simulation", mode);
        }
        response.end("{}");
    });
    await new Promise<void>((ready, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", ready);
    });
    try {
        const address = server.address();
        assert.ok(address && typeof address !== "string");
        const target = { instance: "owned", port: address.port };
        await assert.rejects(assertInstance(target), /unowned/);
        mode = "redirect";
        await assert.rejects(assertInstance(target));
        assert.equal(redirected, false);
        mode = "owned";
        await assertInstance(target);
    } finally {
        server.close();
    }
});
