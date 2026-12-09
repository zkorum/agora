import { expect, it } from "vitest";

import { createApiClient } from "./create-api-client.js";
import { verifyPhoneCode } from "./phone-sign-in.js";

it("a lost SMS verification stays unconfirmed without inferring an identity or replaying the code", async () => {
  const calls: string[] = [];
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: (request) => {
      if (!(request instanceof Request)) throw new Error("Expected Request");
      const path = new URL(request.url).pathname;
      calls.push(path);
      return Promise.reject(new TypeError("Connection lost"));
    },
  });
  await expect(
    verifyPhoneCode({
      client,
      body: {
        phoneNumber: "+33612345678",
        defaultCallingCode: "33",
        code: 123456,
      },
    }),
  ).resolves.toEqual({ kind: "unconfirmed" });
  expect(calls).toEqual(["/api/v1/auth/phone/verify-otp"]);
});
