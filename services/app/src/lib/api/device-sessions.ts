import { z } from "zod";

import type { Client } from "./generated/client/index.js";
import {
  postApiV1AuthSessionsList,
  postApiV1AuthSessionsLogoutAllConfirm,
  postApiV1AuthSessionsLogoutAllOutcome,
} from "./generated/sdk.gen.js";
import type { PostApiV1AuthSessionsListResponse } from "./generated/types.gen.js";
import { confirmWrite } from "./write-recovery.js";

export const deviceSessionsKey = "device-sessions";
type Session = PostApiV1AuthSessionsListResponse["currentSession"];

// Display only. Scope the reference to this login rather than exposing the public key.
async function withReference(session: Session) {
  const bytes = new TextEncoder().encode(
    `${session.didWrite}:${session.startedAt}`,
  );
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const reference = Array.from(hash.slice(0, 3), (byte) =>
    byte.toString(16).padStart(2, "0"),
  )
    .join("")
    .toUpperCase();
  return { ...session, reference };
}

interface Read {
  client: Client;
  signal: AbortSignal;
}

export async function readDeviceSessions({ client, signal }: Read) {
  const { data } = await postApiV1AuthSessionsList({
    client,
    signal,
    cache: "no-store",
    throwOnError: true,
  });
  return {
    current: await withReference(data.currentSession),
    others: await Promise.all(data.otherSessions.map(withReference)),
  };
}

export type DeviceSession = Awaited<ReturnType<typeof withReference>>;

const pendingKey = "agora:logout-all-operation";

export function pendingLogoutOperation() {
  try {
    return z.uuid().safeParse(sessionStorage.getItem(pendingKey)).data;
  } catch {
    return undefined;
  }
}

export function storeLogoutOperation(operationId: string | undefined) {
  try {
    if (operationId) sessionStorage.setItem(pendingKey, operationId);
    else sessionStorage.removeItem(pendingKey);
  } catch {
    // The open tab can still check its in-memory reference.
  }
}

export async function logoutEverywhere({
  client,
  signal,
  operationId,
  userId,
  onReadError,
}: Read & {
  operationId: string;
  // Recovery never receives authority to send a second write.
  userId: string | undefined;
  onReadError: (cause: unknown) => void;
}) {
  return await confirmWrite({
    signal,
    write:
      userId === undefined
        ? undefined
        : () =>
            postApiV1AuthSessionsLogoutAllConfirm({
              client,
              signal,
              throwOnError: true,
              body: { operationId, expectedUserId: userId },
            }),
    read: async () => {
      const { data } = await postApiV1AuthSessionsLogoutAllOutcome({
        client,
        signal,
        cache: "no-store",
        throwOnError: true,
        body: { operationId },
      });
      return data.confirmed;
    },
    onReadError,
  });
}
