import { QueryClient } from "@tanstack/svelte-query";
import { expect, it, vi } from "vitest";

import { createApiClient } from "./create-api-client.js";
import { phonePolicyOptions } from "./phone-sign-in.js";

it("a stalled phone policy refresh retries once without discarding the last policy", async () => {
  vi.useFakeTimers();
  const cache = new QueryClient();
  const fetch = vi.fn<typeof globalThis.fetch>(() =>
    Promise.resolve(
      new Response(new ReadableStream(), {
        headers: { "Content-Type": "application/json" },
      }),
    ),
  );
  const options = phonePolicyOptions({
    client: createApiClient({
      apiOrigin: new URL("https://api.example"),
      fetch,
    }),
  });
  try {
    cache.setQueryData(options.queryKey, {
      mode: "disabled",
      countryPolicy: { authenticationCountries: [], registrationCountries: [] },
    });
    await Promise.all([
      expect(cache.query({ ...options, staleTime: 0 })).rejects.toMatchObject({
        failure: { kind: "network" },
      }),
      vi.advanceTimersByTimeAsync(20_000),
    ]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(cache.getQueryData(options.queryKey)?.mode).toBe("disabled");
  } finally {
    cache.clear();
    vi.useRealTimers();
  }
});
