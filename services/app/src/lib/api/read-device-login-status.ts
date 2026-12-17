import type { Client } from "./generated/client/index.js";
import { postApiV1AuthCheckLoginStatus } from "./generated/sdk.gen.js";

export async function readDeviceLoginStatus({
  client,
  signal,
}: {
  client: Client;
  signal?: AbortSignal;
}) {
  const { data } = await postApiV1AuthCheckLoginStatus({
    client,
    signal,
    throwOnError: true,
  });
  return data.loggedInStatus;
}
