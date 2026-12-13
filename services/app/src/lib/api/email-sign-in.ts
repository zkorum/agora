import { normalizeEmail } from "../../../../shared/src/types/zod-email.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1AuthEmailAuthenticate } from "./generated/sdk.gen.js";
import type { PostApiV1AuthEmailAuthenticateData } from "./generated/types.gen.js";
import { readDeviceLoginStatus } from "./read-device-login-status.js";

export async function requestEmailCode({
  client,
  body,
}: {
  client: Client;
  body: PostApiV1AuthEmailAuthenticateData["body"];
}) {
  const { data } = await postApiV1AuthEmailAuthenticate({
    client,
    body: { ...body, email: normalizeEmail(body.email) },
    throwOnError: true,
  });
  return data;
}

type SessionCheck =
  { kind: "session-restored"; userId: string } | { kind: "unconfirmed" };

// A session read can confirm access for this email, not whether accounts merged.
// The UI can repeat this check without retaining or resubmitting the code.
export async function checkEmailSignIn({
  client,
  email,
}: {
  client: Client;
  email: string;
}): Promise<SessionCheck> {
  const status = await readDeviceLoginStatus({ client });
  if (
    status.isKnown &&
    status.isRegistered &&
    status.isLoggedIn &&
    status.credentials.email !== null &&
    normalizeEmail(status.credentials.email) === normalizeEmail(email)
  ) {
    return { kind: "session-restored", userId: status.userId };
  }
  return { kind: "unconfirmed" };
}
