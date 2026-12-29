import { expect, it, vi } from "vitest";

import { createClient } from "./generated/client/index.js";
import { watchNotificationStream } from "./notification-stream.js";

it("keeps a live inbox quiet through heartbeats and catches up after a silent stream or hidden tab", async () => {
  vi.useFakeTimers();
  const lifetime = new AbortController();
  const document = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal(
    "window",
    Object.assign(new EventTarget(), { setTimeout, clearTimeout }),
  );
  vi.stubGlobal("document", document);
  vi.stubGlobal("navigator", { onLine: true });
  const encoder = new TextEncoder();
  const connections: ReadableStreamDefaultController<Uint8Array>[] = [];
  const client = createClient({
    baseUrl: "https://api.example",
    fetch: () =>
      Promise.resolve(
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              connections.push(controller);
              controller.enqueue(
                encoder.encode(
                  'event: connected\ndata: {"timestamp":1,"userId":"reader"}\n\n',
                ),
              );
            },
          }),
        ),
      ),
  });
  const refresh = vi.fn<() => Promise<void>>().mockResolvedValue();
  const connectionChanged = vi.fn();
  try {
    const ready = watchNotificationStream({
      client,
      userId: "reader",
      signal: lifetime.signal,
      refresh,
      connectionChanged,
    });
    await vi.advanceTimersByTimeAsync(1);
    await ready;
    expect(connectionChanged).toHaveBeenLastCalledWith(true);
    for (let i = 0; i < 12; i++) {
      await vi.advanceTimersByTimeAsync(30_000);
      connections[0].enqueue(encoder.encode(": heartbeat\n\n"));
    }
    expect(connections).toHaveLength(1);
    expect(refresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(51_000);
    expect(connections).toHaveLength(2);
    expect(refresh).toHaveBeenCalledTimes(1);
    connections[1].enqueue(
      encoder.encode(
        'event: inbox_changed\ndata: {"timestamp":1,"management":false}\n\n'.repeat(
          20,
        ),
      ),
    );
    await vi.advanceTimersByTimeAsync(500);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenLastCalledWith({ management: false });
    connections[1].enqueue(
      encoder.encode(
        'event: inbox_changed\ndata: {"timestamp":2,"management":true}\n\n' +
          'event: inbox_changed\ndata: {"timestamp":3,"management":false}\n\n',
      ),
    );
    await vi.advanceTimersByTimeAsync(500);
    expect(refresh).toHaveBeenLastCalledWith({ management: true });
    document.hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(90_000);
    expect(connections).toHaveLength(2);
    document.hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(500);
    expect(refresh).toHaveBeenCalledTimes(4);
    expect(connections).toHaveLength(3);
  } finally {
    lifetime.abort();
    await vi.advanceTimersByTimeAsync(0);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
