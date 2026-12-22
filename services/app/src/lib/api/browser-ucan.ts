import { build, encode, rsa } from "@ucans/ucans";
import { RSAKeyStore } from "@zkorum/keystore-idb/rsa/index.js";
import { CharSize, HashAlg } from "@zkorum/keystore-idb/types.js";
import { getNewInstance } from "browser-tabs-lock/bundleEntry.js";
import localforage from "localforage";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import {
  browserDeviceKeyPrefix,
  browserDeviceLockName,
  browserDeviceStoreName,
} from "../../../../shared-app-api/src/ucan/browser-device.js";
import {
  httpMethodToAbility,
  httpUrlToResourcePointer,
} from "../../../../shared-app-api/src/ucan/ucan.js";
import { SessionChangedError } from "./session-changed-error.js";

export function createBrowserDevice({ audience }: { audience: string }) {
  const storage = localforage.createInstance({
    name: browserDeviceStoreName,
    driver: localforage.INDEXEDDB,
  });
  const writeKeyName = `${browserDeviceKeyPrefix}:write`;
  const exchangeKeyName = `${browserDeviceKeyPrefix}:exchange`;

  const store = RSAKeyStore.init(
    {
      charSize: CharSize.B8,
      hashAlg: HashAlg.SHA_256,
      storeName: browserDeviceStoreName,
    },
    storage,
  );
  let deviceDid: string | undefined;
  let observedMissingKey = false;

  async function signWith(pair: CryptoKeyPair) {
    // Vue identities use the original RSA did:key encoding of the SPKI bytes.
    const did = rsa.publicKeyToOldDid(await rsa.exportKey(pair.publicKey));
    const issuer = {
      did: () => did,
      jwtAlg: "RS256",
      sign: (message: Uint8Array) => rsa.sign(message, pair.privateKey),
    };
    async function authorize({
      request,
      expectedUserId,
    }: {
      request: Request;
      expectedUserId?: string;
    }) {
      const token = await build({
        issuer,
        audience,
        lifetimeInSeconds: 30,
        addNonce: true,
        facts: expectedUserId ? [{ expectedUserId }] : [],
        capabilities: [
          {
            with: httpUrlToResourcePointer(request.url),
            can: httpMethodToAbility(request.method),
          },
        ],
      });
      return `Bearer ${encode(token)}`;
    }
    return { did, authorize };
  }

  async function withLock<T>({
    operation,
    signal,
  }: {
    operation: () => Promise<T>;
    signal?: AbortSignal;
  }) {
    if ("locks" in navigator) {
      return await navigator.locks.request(
        browserDeviceLockName,
        { signal },
        operation,
      );
    }
    // Use the same fallback lock as Vue on older browsers without Web Locks.
    const lock = getNewInstance();
    if (!(await lock.acquireLock(browserDeviceLockName, 60_000))) {
      throw new Error("Could not acquire the device key lock");
    }
    try {
      if (signal) throwIfAborted(signal);
      return await operation();
    } finally {
      await lock.releaseLock(browserDeviceLockName);
    }
  }

  // A client belongs to one device. Re-read its actual key under the shared
  // lock: another tab can clear or replace it while this tab is still open.
  async function currentSigner({ create }: { create: boolean }) {
    const keys = await store;
    if (deviceDid === undefined) {
      if (await keys.keypairExists(writeKeyName)) {
        // A form opened as a visitor must not submit under another tab's new key.
        if (observedMissingKey) throw new SessionChangedError();
      } else if (create) {
        await keys.createIfDoesNotExist(writeKeyName, exchangeKeyName);
      } else {
        observedMissingKey = true;
        return undefined;
      }
    }
    let pair: CryptoKeyPair;
    try {
      pair = await keys.writeKey(writeKeyName);
    } catch (error) {
      if (deviceDid !== undefined && !(await keys.keypairExists(writeKeyName)))
        throw new SessionChangedError();
      throw error;
    }
    const signer = await signWith(pair);
    if (deviceDid !== undefined && deviceDid !== signer.did)
      throw new SessionChangedError();
    deviceDid = signer.did;
    return signer;
  }

  return {
    isKeyless: () => observedMissingKey && deviceDid === undefined,
    async deviceReference() {
      const signer = await withLock({
        operation: () => currentSigner({ create: false }),
      });
      if (!signer) return undefined;
      const bytes = new TextEncoder().encode(`account-deletion:${signer.did}`);
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      return btoa(String.fromCharCode(...hash));
    },
    authorizationFor: ({
      request,
      create,
      expectedUserId,
    }: {
      request: Request;
      create: boolean;
      expectedUserId?: string;
    }) =>
      withLock({
        signal: request.signal,
        async operation() {
          const signer = await currentSigner({ create });
          return await signer?.authorize({ request, expectedUserId });
        },
      }),
    async prepareKeyReplacement() {
      const signer = await withLock({
        operation: () => currentSigner({ create: false }),
      });
      if (!signer) throw new SessionChangedError();
      // Check retirement outside the lock. Only the key captured before
      // that check can be replaced, even if another tab signs in meanwhile.
      return () =>
        withLock({
          async operation() {
            const current = await currentSigner({ create: false });
            if (current?.did !== signer.did) throw new SessionChangedError();
            const keys = await store;
            await keys.createOverwriteIfAlreadyExists(
              writeKeyName,
              exchangeKeyName,
            );
            deviceDid = (await signWith(await keys.writeKey(writeKeyName))).did;
          },
        });
    },
  };
}
