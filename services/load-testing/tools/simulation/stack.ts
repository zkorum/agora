import { execFile, spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import {
    closeSync,
    mkdtempSync,
    openSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";
import { z } from "zod";
import { providers } from "./providers.ts";

const execute = promisify(execFile);
const services = resolve(import.meta.dirname, "../../..");
const host = "127.0.0.1";
type Engine = "podman" | "docker";

// Check the selected engine before sending it a password, a bind mount or a
// container command. A loopback port on a remote engine is not our loopback.
async function localEngine(engine: Engine) {
    if (engine === "docker") {
        const endpoint =
            process.env.DOCKER_HOST ??
            (
                await execute(engine, [
                    "context",
                    "inspect",
                    "--format",
                    "{{.Endpoints.docker.Host}}",
                ])
            ).stdout.trim();
        if (!endpoint.startsWith("unix:///"))
            throw new Error("Docker requires a local Unix socket");
        return ["--host", endpoint];
    }
    if (process.env.CONTAINER_HOST || process.env.CONTAINER_CONNECTION)
        throw new Error("Refusing overridden Podman connection");
    if (process.platform === "linux") return ["--remote=false"];
    const connections = await execute(engine, [
        "system",
        "connection",
        "list",
        "--format",
        "{{.Default}} {{.Name}} {{.URI}}",
    ]);
    const match = /^true ([\w.-]+) (.+)$/m.exec(connections.stdout);
    if (!match) throw new Error("Missing default Podman connection");
    const uri = URL.parse(match[2]);
    if (uri?.protocol !== "ssh:" || uri.hostname !== host)
        throw new Error("Podman requires a local machine");
    return ["--connection", match[1]];
}

async function freePort() {
    const socket = createServer();
    await new Promise<void>((ready, reject) => {
        socket.once("error", reject);
        socket.listen(0, host, ready);
    });
    const address = socket.address();
    socket.close();
    if (!address || typeof address === "string")
        throw new Error("Missing port");
    return address.port;
}

export async function assertInstance({
    port,
    instance,
}: {
    port: number;
    instance: string;
}) {
    const res = await fetch(
        `http://${host}:${String(port)}/api/v1/auth/session`,
        {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: "{}",
            redirect: "error",
            signal: AbortSignal.timeout(2000),
        },
    );
    if (!res.ok || res.headers.get("x-agora-simulation") !== instance)
        throw new Error("Refusing unowned API");
}

export function stack(engine: Engine) {
    const instance = randomUUID();
    const directory = mkdtempSync(join(tmpdir(), "agora-"));
    const inbox = join(directory, "otp");
    const children = new Set<ChildProcess>();
    const containers: string[] = [];
    let engineArgs: string[] = [];
    let local: Awaited<ReturnType<typeof providers>> | undefined;
    const abort = new AbortController();
    const env = {
        PATH: process.env.PATH,
        HOME: directory,
        TMPDIR: directory,
        AWS_EC2_METADATA_DISABLED: "true",
        DOTENV_CONFIG_PATH: "/dev/null",
    };
    function runEngine(args: string[], vars?: Record<string, string>) {
        return execute(engine, [...engineArgs, ...args], {
            env: { ...process.env, ...vars },
        });
    }

    async function container({
        port,
        args,
        vars,
    }: {
        port: number;
        args: string[];
        vars?: Record<string, string>;
    }) {
        const { stdout } = await runEngine(
            [
                "run",
                "--pull=never",
                "-d",
                "--label",
                `agora.simulation=${instance}`,
                "-p",
                `${host}::${String(port)}`,
                ...args,
            ],
            vars,
        );
        const id = z
            .string()
            .regex(/^[a-f0-9]{64}$/)
            .parse(stdout.trim());
        containers.push(id);
        const binding = await runEngine(["port", id, `${String(port)}/tcp`]);
        const match = /^127\.0\.0\.1:(\d+)$/.exec(binding.stdout.trim());
        if (!match) throw new Error("Refusing non-loopback container binding");
        return { id, port: Number(match[1]) };
    }

    function launch({
        service,
        logName = service,
        args,
        vars,
        python = false,
    }: {
        service: string;
        logName?: string;
        args: string[];
        vars: Record<string, string>;
        python?: boolean;
    }) {
        const path = join(services, service);
        const log = openSync(join(directory, `${logName}.log`), "a", 0o600);
        const child = spawn(
            python ? join(path, ".venv/bin/python") : process.execPath,
            args,
            {
                cwd: python ? directory : path,
                env: { ...env, ...vars },
                stdio: ["ignore", log, log],
            },
        );
        closeSync(log);
        children.add(child);
        child.once("error", (error) => {
            children.delete(child);
            abort.abort(error);
        });
        child.once("exit", () => {
            children.delete(child);
            abort.abort(
                new Error(
                    `${logName} stopped; see ${directory}/${logName}.log`,
                ),
            );
        });
    }

    async function start({
        app,
        translation,
        detection = "off",
        turnstile = false,
        descriptions,
        generation,
        emailUpdates = "off",
        profileReads = false,
    }: {
        app: boolean;
        translation: string;
        detection?: "off" | "success" | "error";
        turnstile?: boolean;
        descriptions: string;
        generation?: string;
        emailUpdates?: string;
        profileReads?: boolean;
    }) {
        engineArgs = await localEngine(engine);
        abort.signal.throwIfAborted();
        writeFileSync(
            join(directory, "instance.json"),
            JSON.stringify({ engine, instance }),
            { mode: 0o600 },
        );
        const password = randomBytes(24).toString("hex");
        const database = `agora_sim_${instance.replaceAll("-", "")}`;
        const pg = await container({
            port: 5432,
            vars: { POSTGRES_PASSWORD: password },
            args: [
                "-e",
                "POSTGRES_PASSWORD",
                "-e",
                `POSTGRES_DB=${database}`,
                "docker.io/library/postgres:16-alpine",
                ...(profileReads
                    ? [
                          "-c",
                          "shared_preload_libraries=pg_stat_statements",
                          "-c",
                          "pg_stat_statements.track_planning=on",
                          "-c",
                          "pg_stat_statements.max=20000",
                      ]
                    : []),
            ],
        });
        abort.signal.throwIfAborted();
        const cache = await container({
            port: 6379,
            args: ["docker.io/valkey/valkey:8-alpine"],
        });
        abort.signal.throwIfAborted();
        const db = `postgres://postgres:${password}@${host}:${String(pg.port)}/${database}`;
        const valkey = `valkey://${host}:${String(cache.port)}`;
        // Only a freshly-created container can be the migration target.
        await runEngine(
            [
                "run",
                "--pull=never",
                "--rm",
                "--label",
                `agora.simulation=${instance}`,
                "--network",
                `container:${pg.id}`,
                "-v",
                `${join(services, "api/database/flyway")}:/flyway/sql:ro`,
                "-e",
                "FLYWAY_POSTGRESQL_TRANSACTIONAL_LOCK=false",
                "-e",
                "FLYWAY_PASSWORD",
                "docker.io/flyway/flyway:latest",
                `-url=jdbc:postgresql://127.0.0.1:5432/${database}`,
                "-user=postgres",
                "-connectRetries=6",
                "-cleanDisabled=true",
                "migrate",
            ],
            { FLYWAY_PASSWORD: password },
        );
        abort.signal.throwIfAborted();
        const psql = (statement: string) =>
            runEngine([
                "exec",
                pg.id,
                "psql",
                "-XqAt",
                "-v",
                "ON_ERROR_STOP=1",
                "-U",
                "postgres",
                "-d",
                database,
                "-c",
                statement,
            ]);
        if (profileReads)
            await psql("CREATE EXTENSION IF NOT EXISTS pg_stat_statements");
        async function sampleDatabase() {
            // Only catalog counters from this run's isolated Postgres. Never return SQL text.
            const [stats, cpu] = await Promise.all([
                psql(`SELECT json_build_object(
                    'calls', sum(calls), 'execMs', sum(total_exec_time),
                    'plans', sum(plans), 'planMs', sum(total_plan_time),
                    'appearanceCalls', coalesce(sum(calls) FILTER (WHERE strpos(query, 'comparison_appearances') > 0), 0),
                    'selectionCalls', coalesce(sum(calls) FILTER (WHERE strpos(query, '"bound_polis_view"') > 0), 0),
                    'selectionPlanMs', coalesce(sum(total_plan_time) FILTER (WHERE strpos(query, '"bound_polis_view"') > 0), 0),
                    'rows', sum(rows), 'hits', sum(shared_blks_hit),
                    'reads', sum(shared_blks_read), 'walBytes', sum(wal_bytes),
                    'evictions', (SELECT dealloc FROM pg_stat_statements_info)
                ) FROM pg_stat_statements
                WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
                  AND strpos(query, 'pg_stat_statements') = 0`),
                runEngine(["exec", pg.id, "cat", "/sys/fs/cgroup/cpu.stat"]),
            ]);
            const usec = /^usage_usec (\d+)$/m.exec(cpu.stdout);
            if (!usec)
                throw new Error(
                    "Read profiling requires cgroup v2 CPU counters",
                );
            return {
                ...z
                    .object({
                        calls: z.number(),
                        execMs: z.number(),
                        plans: z.number(),
                        appearanceCalls: z.number(),
                        selectionCalls: z.number(),
                        selectionPlanMs: z.number(),
                        planMs: z.number(),
                        rows: z.number(),
                        hits: z.number(),
                        reads: z.number(),
                        walBytes: z.number(),
                        evictions: z.number(),
                    })
                    .parse(JSON.parse(stats.stdout)),
                cpuMs: Number(usec[1]) / 1000,
                time: performance.now(),
            };
        }
        const port = await freePort();
        const webPort = await freePort();
        const api = `http://${host}:${String(port)}`;
        const web = `http://${host}:${String(webPort)}`;
        const audience = `did:web:localhost%3A${String(port)}`;
        local = await providers();
        const updates = emailUpdates !== "off";
        const generate = app || generation !== undefined;
        const updateEnvironment = {
            CONVERSATION_EMAIL_UPDATES_ENABLED: String(updates),
            CONVERSATION_EMAIL_UPDATES_KILL_SWITCH: String(!updates),
            CONVERSATION_EMAIL_UPDATE_SITE_BASE_URL: web,
        };
        launch({
            service: "api",
            args: ["--import", "tsx", "src/index.ts"],
            vars: {
                NODE_ENV: "development",
                PORT: String(port),
                SERVER_URL_DEV: api,
                SERVER_DID_DEV: audience,
                CORS_ORIGIN_LIST: web,
                CONNECTION_STRING: db,
                CONNECTION_STRING_READ: db,
                QUEUE_VALKEY_URL: valkey,
                VERIFICATOR_SVC_BASE_URL: api,
                AGORA_OTP_INBOX: inbox,
                AGORA_SIMULATION_ID: instance,
                ...(detection === "off"
                    ? {}
                    : { AGORA_SIMULATION_DETECTION: detection }),
                ...(turnstile
                    ? {
                          TURNSTILE_ENABLED: "true",
                          TURNSTILE_SECRET_KEY: randomBytes(24).toString("hex"),
                          TURNSTILE_ALLOWED_HOSTNAMES: host,
                      }
                    : {}),
                REACHER_BASE_URL: local.endpoint,
                ...(app
                    ? {
                          AWS_ENDPOINT_URL_S3: local.endpoint,
                          AWS_ACCESS_KEY_ID: instance,
                          AWS_SECRET_ACCESS_KEY:
                              randomBytes(24).toString("hex"),
                          MANAGED_MEDIA_MODE: "simulated",
                      }
                    : {}),
                ...updateEnvironment,
                CONVERSATION_EMAIL_UPDATE_SNS_SIMULATOR_ENABLED:
                    String(updates),
                PEPPERS: randomBytes(32).toString("base64"),
                EXPORT_CONVOS_ENABLED: "false",
                AI_SUGGESTIONS_SOURCE: "simulated",
                AI_SUGGESTIONS_ENABLED: "true",
                GATHERING_TO_POLIS_ENABLED: String(generate),
                GATHERING_TO_POLIS_PROVIDER: "simulated",
            },
        });
        if (updates)
            launch({
                service: "conversation-email-update-worker",
                args: ["--import", "tsx", "src/index.ts"],
                vars: {
                    ...updateEnvironment,
                    NODE_ENV: "development",
                    AGORA_DEV_MODE: "true",
                    CONNECTION_STRING: db,
                    QUEUE_VALKEY_URL: valkey,
                    CONVERSATION_EMAIL_UPDATE_PROVIDER: "simulated",
                    CONVERSATION_EMAIL_UPDATE_SIMULATOR_ENABLED: "true",
                    CONVERSATION_EMAIL_UPDATE_SIMULATOR_MODE: emailUpdates,
                    CONVERSATION_EMAIL_UPDATE_WORKER_POLL_INTERVAL_MS: "500",
                },
            });
        if (generate)
            launch({
                service: "api",
                logName: "gathering-to-polis-worker",
                args: [
                    "--import",
                    "tsx",
                    "src/gathering-to-polis-worker/index.ts",
                ],
                vars: {
                    NODE_ENV: "development",
                    AGORA_DEV_MODE: "true",
                    CONNECTION_STRING: db,
                    GATHERING_TO_POLIS_PROVIDER: "simulated",
                    GATHERING_TO_POLIS_SCENARIO: generation ?? "success",
                },
            });
        const analysisWorkers = ["math-updater"];
        if (descriptions !== "off")
            analysisWorkers.push(
                "ai-description-retry-worker",
                "description-translation-retry-worker",
            );
        const workers = [
            ...analysisWorkers,
            "scoring-worker",
            "credit-voting-worker",
        ];
        if (translation !== "off") workers.push("content-translation-worker");
        for (const service of workers) {
            const name = service.replaceAll("-", "_");
            const prefix = name.toUpperCase();
            const vars: Record<string, string> = {
                AGORA_DEV_MODE: "true",
                [`${prefix}_CONNECTION_STRING`]: db,
                [`${prefix}_VALKEY_URL`]: valkey,
            };
            if (analysisWorkers.includes(service)) {
                vars[`${prefix}_AWS_AI_LABEL_SUMMARY_ENABLE`] = "false";
                vars[`${prefix}_AWS_DESCRIPTION_TRANSLATION_ENABLE`] = "false";
                vars[`${prefix}_SIMULATION_PROVIDERS_ENABLE`] = String(
                    descriptions !== "off",
                );
                vars[`${prefix}_AI_DESCRIPTION_SIMULATION_MODE`] = descriptions;
                vars[`${prefix}_DESCRIPTION_TRANSLATION_SIMULATION_MODE`] =
                    descriptions;
            }
            if (service === "content-translation-worker") {
                vars.CONTENT_TRANSLATION_WORKER_TRANSLATION_PROVIDER =
                    "simulated";
                vars.CONTENT_TRANSLATION_WORKER_SIMULATION_MODE = translation;
                vars.CONTENT_TRANSLATION_WORKER_RETRY_INITIAL_SECONDS = "2";
            }
            launch({
                service,
                python: true,
                args: [
                    "-m",
                    service === "content-translation-worker" ||
                    service.endsWith("-retry-worker")
                        ? `${name}.worker`
                        : name,
                ],
                vars,
            });
        }
        if (app)
            launch({
                service: "app",
                args: [
                    "node_modules/vite/bin/vite.js",
                    "dev",
                    "--host",
                    host,
                    "--port",
                    String(webPort),
                    "--strictPort",
                ],
                vars: {
                    VITE_API_ORIGIN: api,
                    VITE_BACK_DID: audience,
                    VITE_SENTRY_ENABLED: "false",
                    VITE_STAGING: "false",
                    VITE_TURNSTILE_SITE_KEY: "",
                },
            });
        async function databaseTool(
            options:
                | { SIMULATION_EMAIL_RECEIPT: "true" }
                | { SIMULATION_AWAIT_RETRY: string },
        ) {
            const result = await execute(
                process.execPath,
                ["--import", "tsx", "scripts/simulation.ts"],
                {
                    cwd: join(services, "api"),
                    signal: abort.signal,
                    env: {
                        ...env,
                        ...options,
                        SIMULATION_PORT: String(pg.port),
                        SIMULATION_PASSWORD: password,
                        SIMULATION_ID: instance,
                    },
                },
            );
            return result.stdout;
        }
        async function checkReceipt() {
            const result = await databaseTool({
                SIMULATION_EMAIL_RECEIPT: "true",
            });
            return z
                .object({
                    participants: z.int().positive(),
                    ownerCopies: z.int().nonnegative(),
                    receipt: z.literal("delivered"),
                })
                .parse(JSON.parse(result));
        }
        async function observe() {
            const result = await databaseTool({
                SIMULATION_AWAIT_RETRY: String(
                    translation === "retryable_error_then_success",
                ),
            });
            const total = z.object({ total: z.int().nonnegative() });
            const population = total.extend({ people: z.int().nonnegative() });
            const revision = z.object({
                input: z.int(),
                processed: z.int().nullable(),
            });
            return z
                .object({
                    votes: population,
                    ballots: population,
                    answers: total,
                    comparisons: population,
                    comparisonAnswers: total,
                    responses: population,
                    translation: z.array(
                        total.extend({ status: z.string(), attempts: z.int() }),
                    ),
                    drainMs: z.int().nonnegative(),
                    scoring: z.array(
                        revision.extend({ scoreId: z.int().nullable() }),
                    ),
                    analysis: z.array(
                        revision.extend({
                            outcome: z
                                .enum(["success", "insufficient_data"])
                                .nullable(),
                            reason: z.string().nullable(),
                        }),
                    ),
                    pending: z.boolean(),
                })
                .parse(JSON.parse(result));
        }
        for (let i = 0; i < 160; i++) {
            abort.signal.throwIfAborted();
            try {
                await assertInstance({ port, instance });
                return {
                    instance,
                    port,
                    web,
                    inbox,
                    checkReceipt,
                    observe,
                    sampleDatabase,
                };
            } catch {
                await wait(250);
            }
        }
        throw new Error(`API not ready; see ${directory}/api.log`);
    }

    async function stop() {
        abort.abort();
        local?.stop();
        await Promise.all(
            [...children].map(async (child) => {
                const exited = new Promise<void>((resolve) =>
                    child.once("close", () => {
                        resolve();
                    }),
                );
                child.kill("SIGTERM");
                const timeout = setTimeout(() => child.kill("SIGKILL"), 5000);
                await exited;
                clearTimeout(timeout);
            }),
        );
        const cleanup = await Promise.allSettled(
            containers.map(async (id) => {
                const owner = await runEngine([
                    "inspect",
                    "--format",
                    '{{index .Config.Labels "agora.simulation"}}',
                    id,
                ]);
                if (owner.stdout.trim() !== instance)
                    throw new Error("Refusing unowned cleanup");
                await runEngine(["rm", "-fv", id]);
            }),
        );
        rmSync(inbox, { recursive: true, force: true });
        if (cleanup.some((item) => item.status === "rejected"))
            throw new Error(
                `Could not safely remove every container. Check label agora.simulation=${instance}`,
            );
    }
    return { start, stop, directory, abort };
}
