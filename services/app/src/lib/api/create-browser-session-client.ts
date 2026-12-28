import type { createBrowserDevice } from "./browser-ucan.js";
import { createApiClient } from "./create-api-client.js";
import type {
  PostApiV1AuthGuestOutcomeData,
  PostApiV1AuthSessionData,
  PostApiV1AuthSessionsLogoutAllOutcomeData,
} from "./generated/types.gen.js";

export const activeSessionPath =
  "/api/v1/auth/session" satisfies PostApiV1AuthSessionData["url"];
const logoutOutcomePath =
  "/api/v1/auth/sessions/logout-all/outcome" satisfies PostApiV1AuthSessionsLogoutAllOutcomeData["url"];
const guestOutcomePath =
  "/api/v1/auth/guest/outcome" satisfies PostApiV1AuthGuestOutcomeData["url"];

export function createBrowserSessionClient({
  apiOrigin,
  audience,
  fetch,
  expectedUserId,
}: {
  apiOrigin: URL;
  audience: string;
  fetch: typeof globalThis.fetch;
  expectedUserId?: () => string | undefined;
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
    authorizationFor: async (request) => {
      const path = new URL(request.url).pathname;
      const actor =
        path === activeSessionPath ||
        path === logoutOutcomePath ||
        path === guestOutcomePath
          ? undefined
          : expectedUserId?.();
      return (await getDevice()).authorizationFor({
        request,
        expectedUserId: actor,
        create: path !== activeSessionPath && path !== logoutOutcomePath,
      });
    },
  });
  return Object.assign(client, {
    isKeyless: () => device?.isKeyless() === true,
    async deviceReference() {
      return (await getDevice()).deviceReference();
    },
    async prepareKeyReplacement() {
      const device = await getDevice();
      return device.prepareKeyReplacement();
    },
  });
}
