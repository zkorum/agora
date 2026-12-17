import "fast-text-encoding";
import { sleep } from "k6";
import { SharedArray } from "k6/data";
import execution from "k6/execution";
import http from "k6/http";
import { Counter, Rate, Trend } from "k6/metrics";
import type { Options } from "k6/options";
import { z } from "zod";
import {
    deviceKey,
    isSubmission,
    lostReply,
    participantClient,
} from "./participation/client.ts";
import { journey } from "./participation/journey.ts";
import { methods, runPlan } from "./participation/plan.ts";

const plan = runPlan.parse(JSON.parse(open(__ENV.AGORA_PLAN)));
const keys = new SharedArray("independent devices", () =>
    z
        .array(deviceKey)
        .nonempty()
        .parse(JSON.parse(open(__ENV.AGORA_DEVICES))),
);
const vus = z.coerce.number().int().positive().parse(__ENV.AGORA_VUS);
const rate = z.coerce.number().int().nonnegative().parse(__ENV.AGORA_RATE);
if (rate > 1000) throw new Error("RATE must be at most 1000");
const success = new Rate("participant_success");
const started = new Counter("participants_started");
const completed = new Counter("participants_completed");
const signing = new Trend("device_signing", true);
const submission = new Trend("submission_http", true);
const confirmedComparisons = new Counter("comparisons_confirmed");
const confirmations = Object.fromEntries(
    methods.map((m) => [m, new Trend(`${m}_confirmation`, true)]),
);

export const options: Options = {
    maxRedirects: 0,
    summaryTrendStats: ["med", "p(95)", "p(99)", "max", "count"],
    scenarios: {
        participation: rate
            ? {
                  // The first iteration starts at zero. End between the last intended
                  // start and the next tick rather than racing the executor's timer.
                  executor: "constant-arrival-rate",
                  rate,
                  timeUnit: "1s",
                  duration: `${String(Math.round(((keys.length - 0.5) * 1000000) / rate))}us`,
                  preAllocatedVUs: vus,
                  gracefulStop: "2m",
              }
            : {
                  executor: "shared-iterations",
                  iterations: keys.length,
                  vus,
                  maxDuration: "30m",
                  gracefulStop: "2m",
              },
    },
    thresholds: {
        participant_success: ["rate==1"],
        participants_completed: [`count==${String(keys.length)}`],
        dropped_iterations: ["count==0"],
        http_req_failed: ["rate==0"],
    },
};

export function setup() {
    const check = http.post(
        `http://127.0.0.1:${String(plan.port)}/api/v1/auth/session`,
        "{}",
        {
            headers: { "Content-Type": "application/json" },
            redirects: 0,
        },
    );
    if (
        check.status !== 200 ||
        check.headers["X-Agora-Simulation"] !== plan.instance
    )
        throw new Error("Refusing unowned API");
}

export default async function participate() {
    started.add(1);
    const index = execution.scenario.iterationInTest;
    let done = false;
    try {
        const post = await participantClient({
            port: plan.port,
            key: keys[index],
            signed: (elapsed) => {
                signing.add(elapsed);
            },
            transport: (request) => {
                const response = http.post(request.url, request.body, {
                    headers: {
                        ...(request.authorization
                            ? { Authorization: request.authorization }
                            : {}),
                        "Content-Type": "application/json",
                    },
                    tags: { name: request.operation },
                    timeout: "10s",
                    redirects: 0,
                });
                const write = isSubmission(request.operation);
                if (write)
                    submission.add(response.timings.duration, {
                        name: request.operation,
                    });
                if (response.status !== 200)
                    throw new Error(
                        `${request.operation}: HTTP ${String(response.status)}`,
                    );
                return plan.fault === "lost-reply" && write
                    ? lostReply
                    : response.json();
            },
        });
        await journey({
            plan,
            index,
            post,
            wait: sleep,
            confirmed: (method, elapsed) => {
                confirmations[method].add(elapsed);
                if (method === "pairwise" || method === "bws")
                    confirmedComparisons.add(1);
            },
        });
        done = true;
        completed.add(1);
    } finally {
        success.add(done);
    }
}
