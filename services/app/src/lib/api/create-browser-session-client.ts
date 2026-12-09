import type { createBrowserDevice } from "./browser-ucan.js";
import { createApiClient } from "./create-api-client.js";

export function createBrowserSessionClient({
  apiOrigin,
  audience,
  fetch,
}: {
  apiOrigin: URL;
  audience: string;
  fetch: typeof globalThis.fetch;
}) {
  let device: ReturnType<typeof createBrowserDevice> | undefined;
  async function getDevice() {
    if (typeof window === "undefined") {
      throw new Error("Device signing requires a browser");
    }
    if (!device) {
      const { createBrowserDevice } = await import("./browser-ucan.js");
      device ??= createBrowserDevice({ audience });
    }
    return device;
  }
  const client = createApiClient({
    apiOrigin,
    fetch,
    authorizationFor: async (request) =>
      (await getDevice()).authorizationFor(request),
  });
  return Object.assign(client, {
    async prepareKeyReplacement() {
      const device = await getDevice();
      return device.prepareKeyReplacement();
    },
  });
}
