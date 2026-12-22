import type { SignInPhone } from "$logic/agora/sign-in-phone.js";

import { boundedRead } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1AccountCredentialVerify,
  postApiV1AccountEmailRequestCode,
  postApiV1AccountPhoneMatch,
  postApiV1AccountPhoneRequestCode,
} from "./generated/sdk.gen.js";
import { readDeviceLoginStatus } from "./read-device-login-status.js";
import { SessionChangedError } from "./session-changed-error.js";

export type AccountCredential =
  { method: "email"; email: string } | { method: "phone"; phone: SignInPhone };

function phoneBody({ phoneNumber, defaultCallingCode }: SignInPhone) {
  return { phoneNumber, defaultCallingCode };
}

export async function requestAccountCode({
  client,
  expectedUserId,
  credential,
  resend,
  token,
  signal,
}: {
  client: Client;
  expectedUserId: string;
  credential: AccountCredential;
  resend: boolean;
  token: string | undefined;
  signal: AbortSignal;
}) {
  const options = { client, signal, throwOnError: true } as const;
  if (credential.method === "email")
    return (
      await postApiV1AccountEmailRequestCode({
        ...options,
        body: {
          email: credential.email,
          expectedUserId,
          isRequestingNewCode: resend,
        },
      })
    ).data;
  return (
    await postApiV1AccountPhoneRequestCode({
      ...options,
      headers: token ? { "x-turnstile-token": token } : undefined,
      body: {
        ...phoneBody(credential.phone),
        expectedUserId,
        isRequestingNewCode: resend,
      },
    })
  ).data;
}

interface AccountCheck {
  client: Client;
  expectedUserId: string;
  credential: AccountCredential;
  signal: AbortSignal;
}

export async function confirmAccountCode({
  client,
  expectedUserId,
  credential,
  code,
  signal,
}: AccountCheck & { code: number }) {
  const body =
    credential.method === "email"
      ? credential
      : { method: credential.method, ...phoneBody(credential.phone) };
  return (
    await postApiV1AccountCredentialVerify({
      client,
      signal,
      throwOnError: true,
      body: { ...body, expectedUserId, code },
    })
  ).data;
}

export async function checkAccountCredential({
  client,
  expectedUserId,
  credential,
  signal,
}: AccountCheck) {
  if (credential.method === "phone") {
    const { data } = await boundedRead({
      client,
      signal,
      read: (options) =>
        postApiV1AccountPhoneMatch({
          ...options,
          body: { ...phoneBody(credential.phone), expectedUserId },
        }),
    });
    return data.matches;
  }
  const status = await readDeviceLoginStatus({ client, signal });
  if (
    !status.isLoggedIn ||
    !status.isRegistered ||
    status.userId !== expectedUserId
  )
    throw new SessionChangedError();
  return status.credentials.email === credential.email;
}
