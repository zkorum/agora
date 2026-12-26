type ToastMessage = {
  readonly id: string;
  readonly message: string;
  readonly persistent?: boolean;
  readonly onDismiss?: () => void;
} & (
  | { readonly link?: { href: string; label: string }; readonly action?: never }
  | {
      readonly action: { label: string; onClick: () => void };
      readonly link?: never;
    }
);

export type ToastNotice = ToastMessage & {
  readonly kind: "status" | "success" | "error";
};

interface ToastHost {
  show: (notice: ToastNotice) => void;
  dismiss: (id: string) => void;
}

// Only mounted browser components subscribe. Notices and timers belong to
// those components, not to a process-wide queue during server rendering.
const hosts = new Set<ToastHost>();

export function subscribeToToasts(host: ToastHost): () => void {
  hosts.add(host);
  return () => hosts.delete(host);
}

function showToast(notice: ToastNotice): void {
  for (const host of hosts) host.show(notice);
}

export function dismissToast(id: string): void {
  for (const host of hosts) host.dismiss(id);
}

export function showStatusToast(content: ToastMessage): void {
  showToast({ ...content, kind: "status" });
}

/** Brief feedback for an outcome that is not already visible in the UI. */
export function showSuccessToast(content: ToastMessage): void {
  showToast({ ...content, kind: "success" });
}

export function showErrorToast(content: ToastMessage): void {
  showToast({ ...content, kind: "error" });
}

// A clipboard permission prompt can settle after a newer copy action.
let latestCopyAttempt = 0;

export async function copyTextWithFeedback({
  text,
  successMessage,
  failureMessage,
}: {
  text: string;
  successMessage: string;
  failureMessage: string;
}): Promise<void> {
  if (typeof window === "undefined") return;
  const attempt = ++latestCopyAttempt;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    if (attempt === latestCopyAttempt) {
      showErrorToast({
        id: "clipboard-copy",
        message: failureMessage,
      });
    }
    return;
  }
  if (attempt === latestCopyAttempt) {
    showSuccessToast({ id: "clipboard-copy", message: successMessage });
  }
}
