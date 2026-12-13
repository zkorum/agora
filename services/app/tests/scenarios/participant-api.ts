import { once } from "node:events";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";

import type { PostApiV1AuthSessionResponse } from "#lib/api/generated/types.gen.js";

export type ParticipantApiHandler = (request: {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
}) => Promise<void>;

// SSR and the browser must reach the same per-test server. The participant
// Playwright config points VITE_API_ORIGIN at the port after the app's.
export async function withParticipantApi({
  baseURL,
  allowAuthorization = true,
  handle,
  run,
}: {
  baseURL: string | undefined;
  allowAuthorization?: boolean;
  handle: ParticipantApiHandler;
  run: () => Promise<void>;
}) {
  if (!baseURL) throw new Error("Missing browser origin");
  const app = new URL(baseURL);
  let handlerFailure: Error | undefined;
  const server = createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", app.origin);
    res.setHeader(
      "Access-Control-Allow-Headers",
      allowAuthorization
        ? "Content-Type, Accept-Language, Authorization"
        : "Content-Type, Accept-Language",
    );
    res.setHeader("Access-Control-Allow-Methods", "POST");
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/api/v1/auth/session") {
      res.end(
        JSON.stringify({
          kind: "visitor",
        } satisfies PostApiV1AuthSessionResponse),
      );
      return;
    }
    async function respond() {
      try {
        await handle({ req, res, url: new URL(req.url ?? "/", app) });
      } catch (error) {
        // Navigation can cancel an in-flight read. Other exceptions are
        // fixture failures, even if the client recovers from the 500.
        if (res.destroyed) return;
        handlerFailure ??= new Error("Participant API handler failed", {
          cause: error,
        });
        if (res.headersSent) res.destroy();
        else res.writeHead(500).end();
      }
    }
    void respond();
  });
  server.listen(Number(app.port) + 1, app.hostname);
  await once(server, "listening");
  try {
    await run();
  } finally {
    await server[Symbol.asyncDispose]();
  }
  if (handlerFailure) throw handlerFailure;
}
