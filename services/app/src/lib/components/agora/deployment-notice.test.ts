import { writable } from "svelte/store";
import { expect, it, vi } from "vitest";

import * as m from "#lib/paraglide/messages.js";
import { subscribeToToasts, type ToastNotice } from "$ui/shared/toast.js";

import { observeMaintenance } from "../../../../../shared/src/browser/maintenance.js";
import { watchDeployment } from "./deployment-notice.js";

it("holds a detected update until maintenance clears and respects dismissal", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { location: { href: "https://app.example/" } });
  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      new Response(null, {
        status: 204,
        headers: { "X-Agora-Maintenance": "off" },
      }),
    ),
  );
  const notices = new Map<string, ToastNotice>();
  const unsubscribe = subscribeToToasts({
    show(notice) {
      notices.set(notice.id, notice);
    },
    dismiss(id) {
      notices.delete(id);
    },
  });
  const available = writable(false);
  const stop = watchDeployment({
    available,
    check: () => Promise.resolve(false),
  });
  const maintenance = {
    origin: "https://api.example",
    status: 503,
    marker: "on",
  };
  try {
    await Promise.resolve();
    observeMaintenance(maintenance);
    available.set(true);
    expect([...notices.values()]).toMatchObject([
      { message: m.planned_maintenance() },
    ]);
    await vi.advanceTimersByTimeAsync(30_000);
    expect([...notices.values()]).toMatchObject([
      { message: m.update_available(), action: { label: m.refresh() } },
    ]);
    const [notice] = notices.values();
    notice.onDismiss?.();
    observeMaintenance(maintenance);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(notices.size).toBe(0);
  } finally {
    stop();
    unsubscribe();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
