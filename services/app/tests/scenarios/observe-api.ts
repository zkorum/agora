import type { Page, Request } from "@playwright/test";

// Count browser requests, including intercepted responses and cancelled reads.
// SSR runs in a different process. Never capture credentials, bodies or query strings.
export async function observeApi({
  page,
  phase,
  run,
}: {
  page: Page;
  phase: string;
  run: () => Promise<void>;
}) {
  const counts = new Map<string, number>();
  function record(request: Request) {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/v1/") && request.method() !== "OPTIONS")
      counts.set(path, (counts.get(path) ?? 0) + 1);
  }
  page.on("request", record);
  try {
    await run();
    console.info(
      JSON.stringify({ phase, requests: Object.fromEntries(counts) }),
    );
    return counts;
  } finally {
    page.off("request", record);
  }
}
