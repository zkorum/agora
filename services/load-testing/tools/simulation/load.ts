import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import type { deviceKey } from "../../src/participation/client.ts";
import type { Plan } from "../../src/participation/plan.ts";
import { assertInstance } from "./stack.ts";

const summary = z.object({
    metrics: z.object({
        comparisons_confirmed: z.object({ count: z.int() }).optional(),
    }),
});

export async function runLoad({
    directory,
    plan,
    keys,
    vus,
    rate,
    signal,
}: {
    directory: string;
    plan: Plan;
    keys: readonly z.infer<typeof deviceKey>[];
    vus: number;
    rate: number;
    signal: AbortSignal;
}) {
    signal.throwIfAborted();
    await assertInstance(plan);
    const devices = join(directory, "keys.json");
    const report = join(directory, "summary.json");
    try {
        await writeFile(devices, JSON.stringify(keys), { mode: 0o600 });
        signal.throwIfAborted();
        const child = spawn(
            "k6",
            [
                "run",
                "--no-usage-report",
                "--summary-export",
                report,
                "dist/participation.cjs",
            ],
            {
                cwd: resolve(import.meta.dirname, "../.."),
                stdio: "inherit",
                env: {
                    PATH: process.env.PATH,
                    HOME: directory,
                    AGORA_PLAN: join(directory, "plan.json"),
                    AGORA_DEVICES: devices,
                    AGORA_VUS: String(Math.min(vus, keys.length)),
                    AGORA_RATE: String(rate),
                },
            },
        );
        let escalation: NodeJS.Timeout | undefined;
        const terminate = () => {
            child.kill("SIGTERM");
            escalation = setTimeout(() => child.kill("SIGKILL"), 5000);
            escalation.unref();
        };
        signal.addEventListener("abort", terminate, { once: true });
        try {
            await once(child, "close");
        } finally {
            signal.removeEventListener("abort", terminate);
            clearTimeout(escalation);
        }
        signal.throwIfAborted();
        if (child.exitCode !== 0) return { success: false } as const;
        const { metrics } = summary.parse(
            JSON.parse(await readFile(report, "utf8")),
        );
        return {
            success: true,
            comparisons: metrics.comparisons_confirmed?.count ?? 0,
        } as const;
    } finally {
        await rm(devices, { force: true });
    }
}
