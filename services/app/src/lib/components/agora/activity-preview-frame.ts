import type { ActivityPreviewInput } from "./activity-preview-input.js";
import type { ReadPreviewAnalysis } from "./preview-report-input.js";

export type ConnectPreviewAnalysis = (
  signal: AbortSignal,
) => ReadPreviewAnalysis;

export interface ActivityPreviewSession {
  input: ActivityPreviewInput;
  readAnalysis?: ReadPreviewAnalysis;
  exit: () => void;
}

type MountPreview = (session: ActivityPreviewSession) => void;

// The capability belongs to a particular SSR shell, not its WindowProxy (which
// survives navigation). Direct visits have no opener and receive no snapshot.
export interface ActivityPreviewRoot extends HTMLElement {
  connectPreview?: (mount: Promise<MountPreview>) => void;
}

export function connectActivityPreviewFrame({
  frame,
  getInput,
  connectAnalysis,
  exit,
  ready,
  unavailable,
}: {
  frame: HTMLIFrameElement;
  getInput: () => ActivityPreviewInput | undefined;
  connectAnalysis?: ConnectPreviewAnalysis;
  exit: () => void;
  ready: () => void;
  unavailable: () => void;
}): () => void {
  const expectedUrl = frame.src;
  const controller = new AbortController();
  const { signal } = controller;
  const timer = window.setTimeout(fail, 10000);

  function fail() {
    if (!signal.aborted && frame.isConnected) unavailable();
    disconnect();
  }

  function disconnect() {
    controller.abort();
    window.clearTimeout(timer);
  }

  async function load() {
    const doc = frame.contentDocument;
    const root = doc?.querySelector<ActivityPreviewRoot>(
      "#activity-preview-root",
    );
    if (doc?.URL !== expectedUrl || !root) {
      fail();
      return;
    }
    const current = () =>
      !signal.aborted && frame.isConnected && frame.contentDocument === doc;
    // Never bootstrap a replacement document, even another copy of the shell.
    frame.addEventListener("load", fail, { signal });
    // Removing an iframe also fires pagehide, synchronously during DOM teardown.
    // Let its attachment disconnect before deciding this was a navigation.
    doc.defaultView?.addEventListener(
      "pagehide",
      () => {
        queueMicrotask(fail);
      },
      { signal },
    );
    try {
      const { bootstrapUrl } = await import("./activity-preview-bootstrap.js");
      if (!current()) return;
      const mount = await new Promise<MountPreview>((resolve, reject) => {
        root.connectPreview = resolve;
        signal.addEventListener("abort", reject, { once: true });
        const script = doc.createElement("script");
        script.type = "module";
        script.src = bootstrapUrl;
        script.onerror = () => {
          reject(new Error("Preview script unavailable"));
        };
        doc.head.append(script);
      });
      if (!current()) return;
      const input = getInput();
      if (!input) {
        fail();
        return;
      }
      const read = connectAnalysis?.(signal);
      mount({
        input,
        readAnalysis: read
          ? async (checkpointId, invalidate) => {
              if (!current()) return { kind: "unavailable" };
              try {
                const report = await read(checkpointId, () => {
                  if (current()) invalidate?.();
                });
                return current() ? report : { kind: "unavailable" };
              } catch {
                // Never pass an SDK error or request across the frame boundary.
                return { kind: "retry" };
              }
            }
          : undefined,
        exit: () => {
          if (current()) exit();
        },
      });
      window.clearTimeout(timer);
      ready();
    } catch {
      if (current()) fail();
    } finally {
      delete root.connectPreview;
    }
  }

  frame.addEventListener("load", () => void load(), { once: true, signal });
  return disconnect;
}
