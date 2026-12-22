import { boundedRead } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1AuthCheckLoginStatus } from "./generated/sdk.gen.js";

export async function readDeviceLoginStatus({
  client,
  signal = new AbortController().signal,
}: {
  client: Client;
  signal?: AbortSignal;
}) {
  const { data } = await boundedRead({
    client,
    signal,
    read: (options) => postApiV1AuthCheckLoginStatus(options),
  });
  return data.loggedInStatus;
}
