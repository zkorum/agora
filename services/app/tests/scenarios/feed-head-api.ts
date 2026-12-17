import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { json } from "node:stream/consumers";
import { setTimeout } from "node:timers/promises";
import { z } from "zod";

import type { PostApiV1ConversationFeedHeadResponse } from "#lib/api/generated/types.gen.js";

const step = z.enum(["ok", "unavailable", "reset", "slow"]);
const body = z.object({ sortAlgorithm: z.enum(["new", "following"]) });

async function handleFeedHead({
  request,
  response,
  steps,
}: {
  request: IncomingMessage;
  response: ServerResponse;
  steps: z.infer<typeof step>[];
}) {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Expose-Headers", "Retry-After");
  response.setHeader("Access-Control-Allow-Methods", "POST");
  response.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization",
  );
  if (request.url !== "/api/v1/conversation/feed/head") {
    response.writeHead(404).end();
    return;
  }
  if (request.method === "OPTIONS") {
    response.writeHead(204).end();
    return;
  }
  if (request.method !== "POST") {
    response.writeHead(405, { Allow: "POST, OPTIONS" }).end();
    return;
  }
  try {
    body.parse(await json(request));
  } catch {
    response.writeHead(400).end();
    return;
  }
  const next = steps.shift() ?? "ok";
  if (next === "reset") {
    response.destroy();
    return;
  }
  if (next === "unavailable") {
    response.writeHead(503, { "Retry-After": "1" }).end();
    return;
  }
  if (next === "slow") await setTimeout(1000);
  const page = {
    topConversationSlugIdList: ["demo"],
  } satisfies PostApiV1ConversationFeedHeadResponse;
  response.writeHead(200, { "Content-Type": "application/json" });
  response.end(JSON.stringify(page));
}

// Each matching POST consumes one step; preflights don't advance the scenario.
export function createFeedHeadScenario(
  sequence: readonly z.infer<typeof step>[],
) {
  const steps = [...sequence];
  return createServer((request, response) => {
    void handleFeedHead({ request, response, steps });
  });
}

if (import.meta.main) {
  createFeedHeadScenario(z.array(step).parse(process.argv.slice(2))).listen(
    4184,
    "127.0.0.1",
  );
}
