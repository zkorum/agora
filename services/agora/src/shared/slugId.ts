/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { toString } from "uint8arrays/to-string";

/** Generate an independent URL identifier; the row's database ID is never an input. */
export function generateRandomSlugId(byteLength: 5 | 6 | 16 = 5): string {
    const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
    return toString(bytes, "base64url");
}
