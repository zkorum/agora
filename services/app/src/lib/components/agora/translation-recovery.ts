// All pending subjects on an admitted page share one read and one retry
// schedule. This is also the fallback for projects (no public SSE handle),
// excess topics and lost signals. No recovery path submits a request.
const pageDelays = [450, 700, 1300, 2000, 4000, 8000, 15000, 30000];
// Each contribution needs its own signed read. Give live completions time to
// arrive, then spread fallback reads across readers without delaying the UI.
const individualDelays = [1000, 4000, 10000, 18000, 30000];
const burstWindow = 100;

interface Reader {
  refresh: () => Promise<{ isError: boolean }>;
  onResult: (result: { isError: boolean; exhausted: boolean }) => void;
}

function createPageChecks(individual: boolean) {
  const delays = individual ? individualDelays : pageDelays;
  const readers = new Set<Reader>();
  const controller = new AbortController();
  let timer: number | undefined;
  let due = Infinity;
  let running = false;
  let signalled = false;
  let attempt = 0;

  function schedule(delay: number) {
    const jitter =
      individual && Number.isFinite(delay)
        ? Math.random() * Math.min(delay, 1000)
        : 0;
    due = Math.min(due, Date.now() + delay + jitter);
    if (running || controller.signal.aborted) return;
    window.clearTimeout(timer);
    if (!document.hidden && navigator.onLine && Number.isFinite(due))
      timer = window.setTimeout(
        () => void check(),
        Math.max(0, due - Date.now()),
      );
  }

  async function check() {
    if (document.hidden || !navigator.onLine || running) return;
    const batch = [...readers];
    const first = batch.at(0);
    if (!first) return;
    running = true;
    due = Infinity;
    // Completion bursts from activity cards must not use up a slower
    // project's fallback budget on the same page.
    if (!signalled) attempt++;
    signalled = false;
    let isError = true;
    try {
      ({ isError } = await first.refresh());
    } catch {
      // The page owns its error presentation and authorization handling.
    } finally {
      running = false;
    }
    // A newer completion or reader can arrive during this read. Only
    // resolve readers in the original batch; keep one trailing deadline.
    const delay = delays.at(attempt);
    for (const reader of batch)
      if (readers.has(reader))
        reader.onResult({
          isError,
          exhausted: delay === undefined && due === Infinity,
        });
    schedule(delay ?? Infinity);
  }

  function signal() {
    signalled = true;
    schedule(burstWindow);
  }
  function resume() {
    if (!document.hidden && navigator.onLine) signal();
    else window.clearTimeout(timer);
  }
  window.addEventListener("online", resume, { signal: controller.signal });
  window.addEventListener("offline", resume, { signal: controller.signal });
  document.addEventListener("visibilitychange", resume, {
    signal: controller.signal,
  });

  return {
    add(reader: Reader) {
      readers.add(reader);
      attempt = 0;
      schedule(delays[0]);
    },
    remove(reader: Reader) {
      readers.delete(reader);
      return readers.size;
    },
    signal,
    dispose() {
      readers.clear();
      controller.abort();
      window.clearTimeout(timer);
    },
  };
}

export function createTranslationRecovery() {
  const pages = new Map<string, ReturnType<typeof createPageChecks>>();
  return {
    watch({
      key,
      individual = false,
      ...reader
    }: Reader & { key: string; individual?: boolean }) {
      const page = pages.get(key) ?? createPageChecks(individual);
      pages.set(key, page);
      page.add(reader);
      return {
        signal: page.signal,
        stop: () => {
          if (!page.remove(reader)) {
            page.dispose();
            pages.delete(key);
          }
        },
      };
    },
    dispose() {
      for (const page of pages.values()) page.dispose();
      pages.clear();
    },
  };
}
