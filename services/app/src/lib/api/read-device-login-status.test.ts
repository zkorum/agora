import { expect, it } from "vitest";

import { createApiClient } from "./create-api-client.js";
import type { PostApiV1AuthCheckLoginStatusResponse } from "./generated/types.gen.js";
import { readDeviceLoginStatus } from "./read-device-login-status.js";

const unknownDevice = {
  isKnown: false,
  isLoggedIn: false,
  isRegistered: false,
  credentials: { email: null, phone: null, rarimo: null },
} satisfies PostApiV1AuthCheckLoginStatusResponse["loggedInStatus"];

function read(response: Response) {
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: () => Promise.resolve(response),
  });
  return readDeviceLoginStatus({ client });
}

it("accepts an unknown device only with null credentials", async () => {
  await expect(
    read(Response.json({ loggedInStatus: unknownDevice })),
  ).resolves.toEqual(unknownDevice);
  for (const key of ["email", "phone", "rarimo"]) {
    const credentials = { ...unknownDevice.credentials, [key]: "unexpected" };
    await expect(
      read(
        Response.json({ loggedInStatus: { ...unknownDevice, credentials } }),
      ),
    ).rejects.toMatchObject({ failure: { kind: "invalid-response" } });
  }
});

it("does not turn a failed session check into signed-out state", async () => {
  await expect(read(new Response(null, { status: 503 }))).rejects.toThrow();
});
