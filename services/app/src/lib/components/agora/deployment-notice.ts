import type { Readable } from "svelte/store";

import * as m from "#lib/paraglide/messages.js";
import { dismissToast, showStatusToast } from "$ui/shared/toast.js";

import { subscribeToMaintenance } from "../../../../../shared/src/browser/maintenance.js";

const id = "deployment";
let updateDismissed = false;

export function watchDeployment({
  available,
  check,
}: {
  available: Readable<boolean>;
  check: () => Promise<boolean>;
}) {
  let maintenance = false;
  let updated = false;
  let phase: "mounting" | "ready" | "stopped" = "mounting";

  function showNotice() {
    if (phase !== "ready") return;
    if (maintenance) {
      showStatusToast({
        id,
        message: m.planned_maintenance(),
        persistent: true,
      });
      return;
    }
    if (!updated || updateDismissed) {
      dismissToast(id);
      return;
    }
    showStatusToast({
      id,
      message: m.update_available(),
      persistent: true,
      onDismiss: () => {
        updateDismissed = true;
      },
      action: {
        label: m.refresh(),
        onClick: () => {
          window.location.reload();
        },
      },
    });
  }

  const unsubscribeMaintenance = subscribeToMaintenance((active) => {
    maintenance = active;
    showNotice();
    if (!active && !updated) void check();
  });
  const unsubscribeVersion = available.subscribe((value) => {
    updated = value;
    if (!maintenance) showNotice();
  });
  queueMicrotask(() => {
    if (phase === "stopped") return;
    phase = "ready";
    showNotice();
  });

  return () => {
    phase = "stopped";
    unsubscribeMaintenance();
    unsubscribeVersion();
    dismissToast(id);
  };
}
