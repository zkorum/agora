import { throwIfAborted } from "src/shared/browser/abort";
import { loadTurnstile } from "src/shared/browser/turnstile";
import { TRANSLATION_TURNSTILE_ACTION } from "src/shared/types/turnstile";
import { processEnv } from "src/utils/processEnv";

// Vue translation queries can originate in cards, dialogs or the reading
// drawer. Mount the requested widget only for the lifetime of that query.
export async function translationChallenge(signal: AbortSignal) {
  const sitekey = processEnv.VITE_TURNSTILE_SITE_KEY;
  if (!sitekey) throw new Error("Translation verification unavailable");
  throwIfAborted(signal);
  const widget = await loadTurnstile();
  throwIfAborted(signal);
  const container = document.createElement("div");
  container.classList.add("fixed-center", "z-max");
  document.body.append(container);
  let id: string | undefined;
  const listeners = new AbortController();
  try {
    return await new Promise<string>((resolve, reject) => {
      function fail() {
        reject(new Error("Translation verification failed"));
      }
      signal.addEventListener("abort", fail, { signal: listeners.signal });
      document.addEventListener(
        "keydown",
        (event) => {
          if (event.key === "Escape") fail();
        },
        { signal: listeners.signal }
      );
      id = widget.render(container, {
        sitekey,
        action: TRANSLATION_TURNSTILE_ACTION,
        appearance: "interaction-only",
        size: "flexible",
        callback: resolve,
        "expired-callback": fail,
        "error-callback": fail,
      });
    });
  } finally {
    listeners.abort();
    if (id !== undefined) widget.remove(id);
    container.remove();
  }
}
