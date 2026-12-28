import { browserDeviceStoreName } from "../../../../shared-app-api/src/ucan/browser-device.js";

export async function mayHaveBrowserDevice(): Promise<boolean> {
  try {
    if (typeof indexedDB.databases !== "function") return true;
    const databases = await indexedDB.databases();
    return databases.some(({ name }) => name === browserDeviceStoreName);
  } catch {
    return true;
  }
}
