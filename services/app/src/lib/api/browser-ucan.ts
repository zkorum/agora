import { build, encode, rsa } from "@ucans/ucans";
import { RSAKeyStore } from "@zkorum/keystore-idb/rsa/index.js";
import { CharSize, HashAlg } from "@zkorum/keystore-idb/types.js";
import { getNewInstance } from "browser-tabs-lock/bundleEntry.js";
import localforage from "localforage";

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

  async function signWith(pair: CryptoKeyPair) {
    // Vue identities use the original RSA did:key encoding of the SPKI bytes.
    const did = rsa.publicKeyToOldDid(await rsa.exportKey(pair.publicKey));
    const issuer = {
      did: () => did,
      jwtAlg: "RS256",
      sign: (message: Uint8Array) => rsa.sign(message, pair.privateKey),
    };
    async function authorize(request: Request) {
      const token = await build({
        issuer,
        audience,
        lifetimeInSeconds: 30,
        addNonce: true,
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

  async function withLock<T>(operation: () => Promise<T>) {
    if ("locks" in navigator) {
      return await navigator.locks.request(browserDeviceLockName, operation);
    }
    // Use the same fallback lock as Vue on older browsers without Web Locks.
    const lock = getNewInstance();
    if (!(await lock.acquireLock(browserDeviceLockName, 60_000))) {
      throw new Error("Could not acquire the device key lock");
    }
    try {
      return await operation();
    } finally {
      await lock.releaseLock(browserDeviceLockName);
    }
  }

  // A client belongs to one device. Re-read its actual key under the shared
  // lock: another tab can clear or replace it while this tab is still open.
  async function currentSigner() {
    const keys = await store;
    if (deviceDid === undefined) {
      await keys.createIfDoesNotExist(writeKeyName, exchangeKeyName);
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
    authorizationFor: (request: Request) =>
      withLock(async () => {
        const signer = await currentSigner();
        return await signer.authorize(request);
      }),
    async prepareKeyReplacement() {
      const { did } = await withLock(currentSigner);
      // Check retirement outside the lock. Only the key captured before
      // that check can be replaced, even if another tab signs in meanwhile.
      return () =>
        withLock(async () => {
          const current = await currentSigner();
          if (current.did !== did) throw new SessionChangedError();
          const keys = await store;
          await keys.createOverwriteIfAlreadyExists(
            writeKeyName,
            exchangeKeyName,
          );
          deviceDid = (await signWith(await keys.writeKey(writeKeyName))).did;
        });
    },
  };
}
