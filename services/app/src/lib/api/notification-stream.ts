import type { Client } from "./generated/client/index.js";
import type { GetApiV1RealtimeStreamData } from "./generated/types.gen.js";

export function watchNotificationStream({
  client,
  signal,
  refresh,
}: {
  client: Client;
  signal: AbortSignal;
  refresh: () => Promise<void>;
}) {
  let retry: ReturnType<typeof setTimeout> | undefined;
  let pending: ReturnType<typeof setTimeout> | undefined;
  let refreshing: Promise<void> | undefined;
  let releaseFirstRead: (() => void) | undefined;
  const ready = new Promise<void>((resolve) => {
    const deadline = setTimeout(() => releaseFirstRead?.(), 150);
    releaseFirstRead = () => {
      clearTimeout(deadline);
      releaseFirstRead = undefined;
      resolve();
    };
  });

  function scheduleRefresh() {
    if (signal.aborted || pending || document.hidden) return;
    pending = setTimeout(() => void flush(), 250);
  }

  async function flush() {
    await refreshing;
    pending = undefined;
    if (!signal.aborted) refreshing = refresh();
  }

  function resume() {
    if (retry === undefined || document.hidden || !navigator.onLine) return;
    clearTimeout(retry);
    retry = undefined;
    void connect();
  }

  async function connect() {
    try {
      const { stream } = await client.sse.get({
        url: "/api/v1/realtime/stream" satisfies GetApiV1RealtimeStreamData["url"],
        security: [{ scheme: "bearer", type: "http" }],
        headers: { Accept: "text/event-stream" },
        signal,
        sseMaxRetryAttempts: 1,
        onSseEvent({ event }) {
          if (event === "connected" && releaseFirstRead) releaseFirstRead();
          else if (event === "connected" || event === "notification")
            scheduleRefresh();
        },
      });
      for await (const _ of stream) {
        if (signal.aborted) return;
      }
    } catch {
      if (signal.aborted) return;
    }
    releaseFirstRead?.();
    if (!signal.aborted) retry = setTimeout(resume, 10_000);
  }

  window.addEventListener("online", resume, { signal });
  document.addEventListener("visibilitychange", resume, { signal });
  signal.addEventListener("abort", () => {
    releaseFirstRead?.();
    clearTimeout(retry);
    clearTimeout(pending);
  });
  void connect();
  return ready;
}
