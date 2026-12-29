import {
  zodSSEConnectedData,
  zodSSEEventDataByType,
} from "../../../../shared/src/types/sse.js";
import {
  getExponentialBackoffDelayMs,
  parseRetryAfterMs,
  shouldRetrySSEStatus,
} from "../../../../shared/src/utils/sseBackoff.js";
import type { Client } from "./generated/client/index.js";
import type { GetApiV1RealtimeStreamData } from "./generated/types.gen.js";
import { createLiveRead } from "./live-read.js";

export function watchNotificationStream({
  client,
  userId,
  signal,
  refresh,
  connectionChanged,
}: {
  client: Client;
  userId: string;
  signal: AbortSignal;
  refresh: (scope: { management: boolean }) => Promise<void>;
  connectionChanged: (connected: boolean) => void;
}) {
  let retry: number | undefined;
  let active: AbortController | undefined;
  let failures = 0;
  let retryAt = 0;
  const request = client.getConfig().fetch;
  let management = false;
  const reads = createLiveRead(async () => {
    const scope = { management };
    management = false;
    await refresh(scope);
  });
  let releaseFirstRead: (() => void) | undefined;
  const ready = new Promise<void>((resolve) => {
    const deadline = setTimeout(() => releaseFirstRead?.(), 150);
    releaseFirstRead = () => {
      clearTimeout(deadline);
      releaseFirstRead = undefined;
      resolve();
    };
  });

  function sync() {
    window.clearTimeout(retry);
    retry = undefined;
    if (signal.aborted || document.hidden || !navigator.onLine) {
      active?.abort();
      active = undefined;
      reads.clearPending();
      if (!signal.aborted) connectionChanged(false);
      return;
    }
    if (active) return;
    const remaining = retryAt - Date.now();
    if (remaining > 0) {
      retry = window.setTimeout(sync, remaining);
      return;
    }
    active = new AbortController();
    void connect(active);
  }

  async function connect(attempt: AbortController) {
    let minimumDelayMs = 0;
    let connected = false;
    const abort = () => {
      attempt.abort();
    };
    let watchdog = window.setTimeout(abort, 15_000);
    try {
      const { stream } = await client.sse.get({
        url: "/api/v1/realtime/stream" satisfies GetApiV1RealtimeStreamData["url"],
        security: [{ scheme: "bearer", type: "http" }],
        headers: { Accept: "text/event-stream", "X-Agora-Inbox": "1" },
        signal: attempt.signal,
        fetch: request
          ? async (input, init) => {
              const response = await request(input, init);
              if (!response.ok) {
                minimumDelayMs =
                  parseRetryAfterMs({
                    value: response.headers.get("Retry-After"),
                    nowMs: Date.now(),
                    maximumDelayMs: 300_000,
                  }) ?? (shouldRetrySSEStatus(response.status) ? 0 : 60_000);
              }
              return response;
            }
          : undefined,
        sseMaxRetryAttempts: 1,
        onSseEvent({ event, retry, data }) {
          if (attempt.signal.aborted) return;
          if (retry !== undefined) minimumDelayMs = Math.min(retry, 300_000);
          if (!connected && event !== "connected") return;
          window.clearTimeout(watchdog);
          watchdog = window.setTimeout(abort, 45_000);
          if (event === "connected") {
            if (zodSSEConnectedData.safeParse(data).data?.userId !== userId) {
              minimumDelayMs = 60_000;
              attempt.abort();
              return;
            }
            connected = true;
            connectionChanged(true);
            if (releaseFirstRead) {
              releaseFirstRead();
              return;
            }
          } else if (event !== "subscription_ready") failures = 0;
          if (
            event === "connected" ||
            event === "inbox_changed" ||
            event === "resync_required"
          ) {
            management ||=
              event !== "inbox_changed" ||
              zodSSEEventDataByType.inbox_changed.safeParse(data).data
                ?.management !== false;
            reads.wake();
          }
        },
      });
      for await (const _ of stream) {
        if (attempt.signal.aborted) break;
      }
    } catch {
      attempt.abort();
    } finally {
      window.clearTimeout(watchdog);
    }
    if (active !== attempt) return;
    active = undefined;
    releaseFirstRead?.();
    connectionChanged(false);
    retryAt =
      Date.now() +
      minimumDelayMs +
      getExponentialBackoffDelayMs({
        failureCount: failures++,
        initialDelayMs: 2_000,
        maximumDelayMs: Math.max(2_000, 30_000 - minimumDelayMs),
        minimumDelayMs: 0,
        multiplier: 2,
        randomUnitInterval: Math.random(),
      });
    sync();
  }

  window.addEventListener("online", sync, { signal });
  window.addEventListener("offline", sync, { signal });
  document.addEventListener("visibilitychange", sync, { signal });
  signal.addEventListener("abort", () => {
    releaseFirstRead?.();
    sync();
    reads.dispose();
  });
  sync();
  return ready;
}
