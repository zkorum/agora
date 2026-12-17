/** Older demo tabs held plaintext responses. Discard only those keys; never
 * hydrate them into a new workspace whose participant may be different. */
export function discardLegacyGatheringResponses() {
  try {
    const storage = window.sessionStorage;
    for (let i = storage.length - 1; i >= 0; i--) {
      const key = storage.key(i);
      if (key?.startsWith("agora:participant:gathering:v1:"))
        storage.removeItem(key);
    }
  } catch {
    // Storage can be blocked. Never read or migrate legacy response content.
  }
}
