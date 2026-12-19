import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { z } from "zod";
import {
    zPostApiV1ConversationCloseResponse,
    zPostApiV1ConversationParticipantQvResultsResponse,
} from "../../../app/src/lib/api/generated/zod.gen.ts";
import { journey } from "../../src/participation/journey.ts";
import type { Post } from "../../src/participation/client.ts";
import {
    method,
    methods,
    runPlan,
    type Project,
} from "../../src/participation/plan.ts";
import {
    device,
    generateReview,
    ideas,
    moderate,
    populate,
    readCode,
} from "./populate.ts";
import { stack } from "./stack.ts";
import { checkAnalysis, checkDescriptionFailure } from "./analysis.ts";
import { runLoad } from "./load.ts";
import { profileReportReads } from "./reportReads.ts";
import { checkEmailUpdate, emailScenario } from "./emailUpdates.ts";

const provider = z.enum([
    "off",
    "success",
    "retryable_error_then_success",
    "retryable_error",
    "non_retryable_error",
]);
const positive = z.coerce.number().int().positive();
const presets = {
    showcase: {},
    workshop: { LINKED: true, ACCOUNTS: true, STEPS: 6 },
    moderation: { METHOD: "mapping", MODERATE: true, ACCOUNTS: true },
    analysis: { PEOPLE: 20, STEPS: 10 },
    "multi-project": { PROJECTS: 2, ORGANIZATIONS: 2, SCOPE: "all" },
};
const preset = z
    .enum(["showcase", "workshop", "moderation", "analysis", "multi-project"])
    .default("showcase")
    .parse(process.env.PRESET);
const flag = z.union([z.boolean(), z.stringbool()]);
const settings = z
    .object({
        ENGINE: z.enum(["podman", "docker"]).default("podman"),
        PEOPLE: positive.max(10000).default(5),
        PROJECTS: positive.max(100).default(1),
        ORGANIZATIONS: positive.max(20).default(1),
        LINKED: flag.default(false),
        MODERATE: flag.default(false),
        METHOD: z.union([method, z.literal("mixed")]).default("mixed"),
        SCOPE: runPlan.shape.scope.default("spread"),
        SEED: z.string().min(1).max(64).default("42"),
        RANKING_STRATEGY: runPlan.shape.rankingStrategy,
        SURVEY: flag.default(true),
        ACCOUNTS: z.union([z.literal("phone"), flag]).default(false),
        STEPS: positive.max(30).default(3),
        PER_TURN: flag.default(false),
        PAUSE: z.coerce.number().min(0).max(60).default(0),
        VUS: positive.max(1000).default(5),
        RATE: z.coerce.number().int().min(0).max(1000).default(0),
        REPORT_READS: positive.max(60).optional(),
        FAULT: runPlan.shape.fault.default("none"),
        CLOSE_QV: flag.optional(),
        DESCRIPTIONS: provider.default("success"),
        TRANSLATION: provider.default("off"),
        DETECTION: z.enum(["off", "success", "error"]).default("off"),
        TURNSTILE: z
            .enum(["off", "success", "reject-then-success"])
            .default("off"),
        EMAIL_UPDATES: emailScenario.or(z.literal("off")).default("off"),
        GENERATION: z
            .enum([
                "success",
                "empty",
                "slow",
                "retry-then-success",
                "unknown-outcome",
                "always-retry",
                "invalid-output",
                "truncated",
                "permanent-failure",
            ])
            .optional(),
    })
    .parse({ ...presets[preset], ...process.env });
const selectedMethods =
    settings.METHOD === "mixed" ? methods : [settings.METHOD];
const closeQv =
    settings.CLOSE_QV ??
    (preset === "analysis" && selectedMethods.includes("qv"));
const mode = z
    .enum(["dev", "empty", "check", "load", "otp"])
    .parse(process.argv[2]);

async function interactive(signal: AbortSignal) {
    if (!signal.aborted) {
        await new Promise<void>((resolve) => {
            signal.addEventListener(
                "abort",
                () => {
                    resolve();
                },
                { once: true },
            );
        });
    }
    if (
        !(
            signal.reason instanceof DOMException &&
            signal.reason.name === "AbortError"
        )
    )
        signal.throwIfAborted();
}

async function run() {
    if (mode === "otp") {
        if (!process.stdout.isTTY)
            throw new Error("Read OTPs only in an interactive terminal");
        const [inbox, destination] = z
            .tuple([z.string(), z.string()])
            .parse(process.argv.slice(3));
        const code = await readCode({ inbox, destination });
        process.stdout.write(`${String(code).padStart(6, "0")}\n`);
        return;
    }
    if (
        process.env.NODE_ENV &&
        !["development", "test"].includes(process.env.NODE_ENV)
    )
        throw new Error("Run the workshop in a dedicated development checkout");
    if (settings.RATE && mode !== "load") throw new Error("RATE requires load");
    if (settings.REPORT_READS && mode !== "load")
        throw new Error("REPORT_READS requires load");
    if (
        settings.REPORT_READS &&
        settings.REPORT_READS * selectedMethods.length > 60
    )
        throw new Error(
            "Survey reports share a 60/min limit. Reduce REPORT_READS or select one METHOD.",
        );
    if (settings.RATE >= settings.PEOPLE)
        throw new Error(
            "Set PEOPLE greater than RATE for a k6 arrival window of at least one second",
        );
    if (
        settings.GENERATION &&
        mode !== "empty" &&
        !selectedMethods.includes("gathering")
    )
        throw new Error("GENERATION requires Gathering");
    const emailUpdates = settings.EMAIL_UPDATES !== "off";
    if (emailUpdates && settings.ACCOUNTS === "phone")
        throw new Error("Email Updates requires email accounts");
    const accounts = emailUpdates || settings.ACCOUNTS;
    if (
        settings.TURNSTILE !== "off" &&
        (accounts !== "phone" || !["check", "load"].includes(mode))
    )
        throw new Error(
            "TURNSTILE requires ACCOUNTS=phone with sim-check or sim-load",
        );
    if (
        settings.DETECTION !== "off" &&
        settings.TRANSLATION === "off" &&
        mode !== "empty"
    )
        throw new Error("DETECTION requires TRANSLATION");
    if (settings.ACCOUNTS === "phone" && settings.PEOPLE > 100)
        throw new Error(
            "Phone accounts use the 100 reserved 202-555-01xx numbers",
        );
    if (settings.LINKED && settings.METHOD !== "mixed")
        throw new Error("LINKED requires mixed activities");
    if (
        settings.MODERATE &&
        (mode === "load" || !selectedMethods.includes("mapping"))
    )
        throw new Error("MODERATE requires dev or check with Mapping");
    if (closeQv && !selectedMethods.includes("qv"))
        throw new Error("CLOSE_QV requires QV");
    const runtime = stack(settings.ENGINE);
    const signal = runtime.abort.signal;
    const cancel = () => {
        runtime.abort.abort();
    };
    process.once("SIGTERM", cancel);
    process.once("SIGINT", cancel);
    process.once("SIGHUP", cancel);
    console.info(`Private run directory: ${runtime.directory}`);
    try {
        await writeFile(
            join(runtime.directory, "settings.json"),
            JSON.stringify(
                { preset, mode, ...settings, CLOSE_QV: closeQv },
                null,
                2,
            ),
        );
        const target = await runtime.start({
            app: mode === "dev" || mode === "empty",
            translation: settings.TRANSLATION,
            detection: settings.DETECTION,
            turnstile: settings.TURNSTILE !== "off",
            descriptions: settings.DESCRIPTIONS,
            generation: settings.GENERATION,
            emailUpdates: settings.EMAIL_UPDATES,
            profileReads: settings.REPORT_READS !== undefined,
        });
        if (
            process.env.SSH_CONNECTION &&
            (mode === "dev" || mode === "empty")
        ) {
            // Preserve both browser origins and the port-bound UCAN audience.
            const forwards = [new URL(target.web).port, String(target.port)]
                .map((port) => `-L 127.0.0.1:${port}:127.0.0.1:${port}`)
                .join(" ");
            console.info(
                `Forward from your workstation: ssh -N -o ExitOnForwardFailure=yes ${forwards} <sandbox-host>`,
            );
        }
        if (mode === "empty") {
            console.info(
                `Open ${target.web}/manage · Ctrl+C disposes the stack`,
            );
            console.info(
                `Read an OTP: node services/load-testing/tools/simulation/run.ts otp ${target.inbox} fresh@example.org`,
            );
            await interactive(signal);
            return;
        }
        const projects: (Project & { projectSlugId: string })[] = [];
        const owners = new Map<string, Post>();
        for (let i = 0; i < settings.ORGANIZATIONS; i++) {
            signal.throwIfAborted();
            const email =
                i === 0
                    ? "owner@example.org"
                    : `owner${String(i + 1)}@example.org`;
            const { post } = await device({ ...target, email });
            const owned = await populate({
                post,
                count: settings.PROJECTS,
                survey: settings.SURVEY,
                methods: selectedMethods,
                accounts: Boolean(accounts),
                emailUpdates,
                offset: projects.length,
                linked: settings.LINKED,
                translate: settings.TRANSLATION !== "off",
            });
            for (const project of owned) owners.set(project.projectSlug, post);
            projects.push(...owned);
        }
        const plan = runPlan.parse({
            ...target,
            projects,
            steps: settings.STEPS,
            seed: settings.SEED,
            rankingStrategy: settings.RANKING_STRATEGY,
            startsAnonymous: !accounts && !settings.SURVEY,
            perTurn: settings.PER_TURN,
            scope: settings.SCOPE,
            pause: settings.PAUSE,
            fault: settings.FAULT,
        });
        const file = join(runtime.directory, "plan.json");
        function projectPeople(index: number) {
            if (plan.scope === "all") return settings.PEOPLE;
            if (plan.scope === "one") return index === 0 ? settings.PEOPLE : 0;
            return Math.ceil((settings.PEOPLE - index) / projects.length);
        }
        if (settings.GENERATION === "truncated" && projectPeople(0) < 2)
            throw new Error(
                "Truncation needs multiple Gathering responses in the first project",
            );
        await writeFile(file, JSON.stringify(plan, null, 2), { mode: 0o600 });
        if (mode === "dev") {
            console.info(
                `Open ${target.web} · facilitator owner@example.org · Ctrl+C disposes the stack`,
            );
            console.info(
                `Read an OTP: node services/load-testing/tools/simulation/run.ts otp ${target.inbox} owner@example.org`,
            );
            for (const p of projects)
                for (const a of p.activities)
                    console.info(
                        `${p.projectSlug} · ${a.method}: ${target.web}/conversation/${a.conversationSlugId}`,
                    );
        }
        const keys: Awaited<ReturnType<typeof device>>["key"][] = [];
        let participant: Post | undefined;
        let comparisonsConfirmed = 0;
        for (let index = 0; index < settings.PEOPLE; index++) {
            signal.throwIfAborted();
            const person = await device({
                ...target,
                discard: plan.fault === "lost-reply",
                ...(accounts === "phone"
                    ? {
                          phoneNumber: `+120255501${String(index).padStart(2, "0")}`,
                          turnstile: settings.TURNSTILE,
                      }
                    : accounts
                      ? { email: `river${String(index)}@example.org` }
                      : {}),
            });
            if (mode === "load") {
                participant ??= person.post;
                keys.push(person.key);
            } else
                await journey({
                    plan,
                    index,
                    post: person.post,
                    wait: async (seconds) => {
                        await wait(seconds * 1000, undefined, { signal });
                    },
                    confirmed: (method, elapsed) => {
                        if (method === "bws" || method === "pairwise")
                            comparisonsConfirmed++;
                        console.info(
                            `Participant ${String(index + 1)} · ${method} confirmed in ${String(elapsed)} ms`,
                        );
                    },
                });
            if (settings.MODERATE && index === 0) {
                const facilitator = owners.get(projects[0].projectSlug);
                const mapping = projects[0].activities.find(
                    (a) => a.method === "mapping",
                );
                if (!facilitator || !mapping)
                    throw new Error("Missing Mapping for moderation");
                await moderate({
                    participant: person.post,
                    facilitator,
                    conversationSlugId: mapping.conversationSlugId,
                });
            }
        }
        let profile;
        if (settings.REPORT_READS) {
            const project = projects[0];
            const post = owners.get(project.projectSlug);
            if (!post || !participant)
                throw new Error("Missing read profile device");
            profile = profileReportReads({
                directory: runtime.directory,
                project,
                post,
                participant,
                sampleDatabase: target.sampleDatabase,
                signal,
                repetitions: settings.REPORT_READS,
            });
        }
        const participate = () =>
            runLoad({
                directory: runtime.directory,
                plan,
                keys,
                vus: settings.VUS,
                rate: settings.RATE,
                signal,
            });
        let load;
        let observed;
        try {
            if (mode === "load")
                load = profile
                    ? await profile.duringLoad(participate)
                    : await participate();
        } finally {
            // Keep persistence evidence even if the concurrent reader or
            // statement sampling fails after participants have submitted.
            if (!signal.aborted) {
                observed = await target.observe();
                await writeFile(
                    join(runtime.directory, "outcomes.json"),
                    JSON.stringify(observed, null, 2),
                );
                console.info("PostgreSQL outcomes", observed);
            }
        }
        if (!observed) throw signal.reason;
        if (load && !load.success)
            throw new Error(
                "Participation load failed; see summary.json and outcomes.json",
            );
        if (load) comparisonsConfirmed = load.comparisons;
        if (mode !== "dev" && settings.TRANSLATION !== "off") {
            const retry =
                settings.TRANSLATION === "retryable_error_then_success";
            const status =
                retry || settings.TRANSLATION === "success"
                    ? "completed"
                    : "failed";
            if (
                !observed.translation.some(
                    (row) =>
                        row.status === status && (!retry || row.attempts > 1),
                ) ||
                (status === "completed" &&
                    observed.translation.some((row) => row.status === "failed"))
            )
                throw new Error(
                    `Missing expected translation outcome: ${settings.TRANSLATION}`,
                );
        }
        const visits =
            settings.PEOPLE * (plan.scope === "all" ? projects.length : 1);
        const expected = (m: (typeof methods)[number]) =>
            selectedMethods.includes(m) ? visits : 0;
        if (
            mode !== "dev" &&
            preset === "analysis" &&
            selectedMethods.includes("mapping") &&
            !observed.analysis.some((row) => row.outcome === "success")
        )
            throw new Error(
                "Analysis preset did not produce an opinion-group result",
            );
        if (
            mode !== "dev" &&
            (observed.pending ||
                observed.votes.total !==
                    expected("mapping") * Math.min(ideas.length, plan.steps) ||
                observed.votes.people !==
                    Math.min(settings.PEOPLE, expected("mapping")) ||
                observed.ballots.total !== expected("qv") ||
                observed.ballots.people !==
                    Math.min(settings.PEOPLE, expected("qv")) ||
                observed.comparisons.total !==
                    expected("bws") + expected("pairwise") ||
                observed.comparisons.people !==
                    Math.min(settings.PEOPLE, observed.comparisons.total) ||
                observed.comparisonAnswers.total !== comparisonsConfirmed ||
                observed.responses.total !== expected("gathering") ||
                observed.responses.people !==
                    Math.min(settings.PEOPLE, expected("gathering")) ||
                observed.answers.total !== (settings.SURVEY ? visits : 0))
        )
            throw new Error(
                "Persisted participation or worker progress did not match the plan",
            );
        if (mode !== "dev" && preset === "analysis") {
            let answers = 0;
            for (const [index, project] of projects.entries()) {
                const people = projectPeople(index);
                if (!people) continue;
                const post = owners.get(project.projectSlug);
                if (!post) throw new Error("Missing project owner");
                answers += await checkAnalysis({
                    project,
                    post,
                    people,
                    votes: people * Math.min(ideas.length, plan.steps),
                    expectDescriptions:
                        settings.DESCRIPTIONS === "success" ||
                        settings.DESCRIPTIONS ===
                            "retryable_error_then_success",
                    signal,
                });
            }
            if (answers !== comparisonsConfirmed)
                throw new Error(
                    "Ranking reports do not match confirmed comparisons",
                );
        }
        if (mode !== "dev" && settings.DESCRIPTIONS.includes("error"))
            await checkDescriptionFailure({
                directory: runtime.directory,
                mode: settings.DESCRIPTIONS,
            });
        if (mode !== "dev" && settings.EMAIL_UPDATES !== "off") {
            const first = projects[0];
            const post = owners.get(first.projectSlug);
            if (!post) throw new Error("Missing project owner");
            const email = await checkEmailUpdate({
                post,
                projectSlugId: first.projectSlugId,
                conversationSlugId: first.activities[0].conversationSlugId,
                people:
                    plan.scope === "spread"
                        ? Math.ceil(settings.PEOPLE / projects.length)
                        : settings.PEOPLE,
                scenario: settings.EMAIL_UPDATES,
                signal,
            });
            const delivery = email.sent
                ? await target.checkReceipt()
                : undefined;
            const report = { ...email, delivery };
            await writeFile(
                join(runtime.directory, "email.json"),
                JSON.stringify(report, null, 2),
            );
            console.info("Email update", report);
            if (
                email.sent &&
                (delivery?.participants !== email.people ||
                    delivery.ownerCopies !== email.ownerCopies)
            )
                throw new Error(
                    "Email delivery did not match the reviewed audience",
                );
        }
        if (settings.GENERATION) {
            const first = projects[0];
            const post = owners.get(first.projectSlug);
            const source = first.activities.find(
                (a) => a.method === "gathering",
            );
            if (!post || !source) throw new Error("Missing Gathering source");
            const review = await generateReview({
                post,
                projectSlugId: first.projectSlugId,
                sourceConversationSlugId: source.conversationSlugId,
                signal,
            });
            await writeFile(
                join(runtime.directory, "generation.json"),
                JSON.stringify(review, null, 2),
            );
            console.info("Gathering → Mapping", review);
            const failure = new Map([
                ["always-retry", "provider_unavailable"],
                ["invalid-output", "invalid_output"],
                ["permanent-failure", "provider_configuration"],
            ]).get(settings.GENERATION);
            if (
                failure
                    ? review.status !== "failed" || review.failure !== failure
                    : review.status !== "ready" ||
                      (settings.GENERATION === "empty"
                          ? review.suggestions !== 0
                          : !review.suggestions)
            )
                throw new Error("Unexpected Gathering → Mapping outcome");
        }
        if (closeQv) {
            const results = [];
            for (const [
                index,
                { activities, projectSlug },
            ] of projects.entries()) {
                const post = owners.get(projectSlug);
                if (!post) throw new Error("Missing project owner");
                const qv = activities.find((a) => a.method === "qv");
                if (!qv) throw new Error("CLOSE_QV requires a QV activity");
                const resource = { conversationSlugId: qv.conversationSlugId };
                const closed = await post(
                    "conversation/close",
                    resource,
                    zPostApiV1ConversationCloseResponse,
                );
                if (!closed.success) throw new Error("QV closure rejected");
                const start = Date.now();
                for (;;) {
                    const result = await post(
                        "conversation/participant/qv/results",
                        resource,
                        zPostApiV1ConversationParticipantQvResultsResponse,
                    );
                    if (result.status === "ready") {
                        const people = projectPeople(index);
                        const units = result.items.reduce(
                            (total, item) => total + item.netUnits,
                            0,
                        );
                        if (
                            mode !== "dev" &&
                            (result.participantCount !== people ||
                                units !== people * 2)
                        )
                            throw new Error(
                                "Published QV result does not match the scheduled ballots",
                            );
                        results.push({
                            projectSlug,
                            people: result.participantCount,
                            units,
                            elapsedMs: Date.now() - start,
                        });
                        break;
                    }
                    if (
                        result.status === "failed" ||
                        Date.now() - start > 60000
                    )
                        throw new Error("QV calculation failed or timed out");
                    await wait(500, undefined, { signal });
                }
                console.info(
                    `QV results ready in ${String(Date.now() - start)} ms`,
                );
            }
            await writeFile(
                join(runtime.directory, "qv.json"),
                JSON.stringify(results, null, 2),
            );
        }
        if (profile) await profile.afterLoad();
        if (mode === "dev") {
            console.info("Dataset ready");
            await interactive(signal);
        } else signal.throwIfAborted();
    } finally {
        await runtime.stop();
    }
}

try {
    await run();
} catch (error) {
    // Container errors can contain the complete command, including database credentials.
    console.error(
        error instanceof Error && !("cmd" in error)
            ? error.message
            : "Container command failed; check the engine and local images",
    );
    process.exitCode = 1;
}
