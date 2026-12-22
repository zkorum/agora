import { expect, test } from "vitest";
import { base64Decode, base64Encode } from "../../src/base64.js";

test("encodes and decodes unpadded standard Base64", () => {
    const bytes = new Uint8Array([0xfb, 0xff]);
    expect(base64Encode(bytes)).toBe("+/8");
    expect(base64Decode("+/8")).toEqual(bytes);
});
