export function createLiveRead(read: () => Promise<unknown>) {
  let pending = false;
  let running = false;
  let timer: number | undefined;
  let disposed = false;
  function schedule() {
    if (!pending || running || disposed || timer !== undefined) return;
    if (document.hidden || !navigator.onLine) return;
    timer = window.setTimeout(() => void run(), 200);
  }
  async function run() {
    timer = undefined;
    if (disposed || document.hidden || !navigator.onLine) return;
    pending = false;
    running = true;
    try {
      await read();
    } finally {
      running = false;
      schedule();
    }
  }
  document.addEventListener("visibilitychange", schedule);
  window.addEventListener("online", schedule);
  function clearPending() {
    pending = false;
    window.clearTimeout(timer);
    timer = undefined;
  }
  return {
    clearPending,
    wake() {
      pending = true;
      schedule();
    },
    dispose() {
      disposed = true;
      clearPending();
      document.removeEventListener("visibilitychange", schedule);
      window.removeEventListener("online", schedule);
    },
  };
}
