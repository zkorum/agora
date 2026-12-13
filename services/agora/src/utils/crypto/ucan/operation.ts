import * as ucans from "@ucans/ucans";
import { getActivePinia } from "pinia";
import { browserDeviceKeyPrefix } from "src/shared-app-api/ucan/browser-device";
import {
  httpMethodToAbility,
  httpPathnameToResourcePointer,
} from "src/shared-app-api/ucan/ucan";
import { useAuthenticationStore } from "src/stores/authentication";
import { processEnv } from "src/utils/processEnv";

import {
  clearStoreWithVerification,
  clearWebCryptoStore,
  withWebCryptoStore,
} from "../store";
import * as DID from "./did/index";
import type { Implementation } from "./implementation";

interface CreateDidReturn {
  did: string;
  prefixedKey: string;
}

export type KeyAction = "overwrite" | "get" | "create";

export const PREFIXED_KEY = browserDeviceKeyPrefix;

async function getDidForKeyAction({
  cryptoStore,
  keyAction,
}: {
  cryptoStore: Implementation;
  keyAction: KeyAction;
}): Promise<CreateDidReturn> {
  const prefixedKey = PREFIXED_KEY;
  switch (keyAction) {
    case "create": {
      // Do not silently mint a new DID on local keystore errors. The backend's
      // check-login-status response is the source of truth for clearing auth state.
      await cryptoStore.keystore.createIfDoesNotExists(prefixedKey);
      break;
    }
    case "overwrite": {
      await cryptoStore.keystore.createOverwriteIfAlreadyExists(prefixedKey);
      break;
    }
    case "get": {
      break;
    }
  }
  const did = await DID.write(cryptoStore, prefixedKey);
  return { did, prefixedKey };
}

export async function createDidIfDoesNotExist(): Promise<CreateDidReturn> {
  return await withWebCryptoStore(async (cryptoStore) =>
    getDidForKeyAction({ cryptoStore, keyAction: "create" })
  );
}

export async function deleteDid(): Promise<void> {
  await clearWebCryptoStore();
}

async function hasExpectedDid({
  cryptoStore,
  didWrite,
}: {
  cryptoStore: Implementation;
  didWrite: string;
}): Promise<boolean> {
  if (!(await cryptoStore.keystore.writeKeyExists(PREFIXED_KEY))) {
    return false;
  }
  return (await DID.write(cryptoStore, PREFIXED_KEY)) === didWrite;
}

export async function runIfCurrentDid<Result>({
  didWrite,
  operation,
}: {
  didWrite: string;
  operation: () => Result;
}): Promise<{ matched: false } | { matched: true; result: Result }> {
  return await withWebCryptoStore(async (cryptoStore) => {
    if (!(await hasExpectedDid({ cryptoStore, didWrite }))) {
      return { matched: false };
    }
    return { matched: true, result: operation() };
  });
}

export async function deleteDidIfCurrent({
  didWrite,
  onDeleted,
  onDeleteFailed,
}: {
  didWrite: string;
  onDeleted: () => void;
  onDeleteFailed: () => void;
}): Promise<boolean> {
  return await withWebCryptoStore(async (cryptoStore) => {
    if (!(await hasExpectedDid({ cryptoStore, didWrite }))) {
      return false;
    }
    try {
      await clearStoreWithVerification({
        clearStore: cryptoStore.keystore.clearStore,
        isStoreEmpty: cryptoStore.keystore.isStoreEmpty,
      });
    } catch (error) {
      onDeleteFailed();
      throw error;
    }
    onDeleted();
    return true;
  });
}

// Default UCAN lifetime for standard API calls (30 seconds)
const DEFAULT_UCAN_LIFETIME_SECONDS = 30;

// Extended UCAN lifetime for file uploads (2 minutes)
export const FILE_UPLOAD_UCAN_LIFETIME_SECONDS = 120;

interface BuildUcanForRequestProps {
  keyAction?: KeyAction;
  pathname: string;
  method: string | undefined;
  lifetimeInSeconds?: number;
}

interface BuildUcanProps extends Omit<BuildUcanForRequestProps, "keyAction"> {
  expectedUserId: string | undefined;
  cryptoStore: Implementation;
  did: string;
  prefixedKey: string;
}

async function buildUcan({
  expectedUserId,
  cryptoStore,
  did,
  prefixedKey,
  pathname,
  method,
  lifetimeInSeconds = DEFAULT_UCAN_LIFETIME_SECONDS,
}: BuildUcanProps): Promise<string> {
  const builder = ucans.Builder.create()
    .issuedBy({
      did: () => did,
      jwtAlg: await cryptoStore.keystore.getUcanAlgorithm(),
      sign: async (msg: Uint8Array) =>
        cryptoStore.keystore.sign(msg, prefixedKey),
    })
    .toAudience(processEnv.VITE_BACK_DID)
    .withLifetimeInSeconds(lifetimeInSeconds)
    .withNonce()
    .claimCapability({
      with: httpPathnameToResourcePointer(pathname),
      can: httpMethodToAbility(method !== undefined ? method : "POST"),
    });
  const u = await (
    expectedUserId ? builder.withFact({ expectedUserId }) : builder
  ).build();
  const encodedUcan = ucans.encode(u);
  return encodedUcan;
}

export async function buildUcanForRequest({
  keyAction = "create",
  pathname,
  method,
  lifetimeInSeconds = DEFAULT_UCAN_LIFETIME_SECONDS,
}: BuildUcanForRequestProps): Promise<string> {
  const { encodedUcan } = await buildUcanForRequestWithDid({
    keyAction,
    pathname,
    method,
    lifetimeInSeconds,
  });
  return encodedUcan;
}

export async function buildUcanForRequestWithDid({
  keyAction = "create",
  pathname,
  method,
  lifetimeInSeconds = DEFAULT_UCAN_LIFETIME_SECONDS,
}: BuildUcanForRequestProps): Promise<{
  didWrite: string;
  encodedUcan: string;
}> {
  const auth =
    getActivePinia() &&
    !pathname.endsWith("/auth/check-login-status") &&
    !pathname.endsWith("/auth/guest/outcome") &&
    keyAction !== "overwrite"
      ? useAuthenticationStore()
      : undefined;
  // A signed-out registration starts with a replacement key. Never bind its
  // verification request to the previous, expired device owner.
  const expectedUserId = auth?.isGuestOrLoggedIn ? auth.userId : undefined;
  return await withWebCryptoStore(async (cryptoStore) => {
    const { did, prefixedKey } = await getDidForKeyAction({
      cryptoStore,
      keyAction,
    });
    const encodedUcan = await buildUcan({
      expectedUserId,
      cryptoStore,
      did,
      prefixedKey,
      pathname,
      method,
      lifetimeInSeconds,
    });
    return { didWrite: did, encodedUcan };
  });
}

export function buildAuthorizationHeader(encodedUcan: string) {
  return {
    Authorization: `Bearer ${encodedUcan}`,
  };
}
