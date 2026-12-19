import { createPinia } from "pinia";
import { describe, expect, it } from "vitest";

import { useAuthenticationStore } from "./authentication";

describe("partial login updates", () => {
  it("preserves registration when only the session expires", () => {
    const auth = useAuthenticationStore(createPinia());
    auth.setLoginStatus({ isKnown: true, userId: "a", isLoggedIn: true });

    auth.setLoginStatus({ isLoggedIn: false });

    expect(auth.isRegistered).toBe(true);
    expect(auth.isGuestOrLoggedIn).toBe(false);
  });

  it("clears login and verification when a known device becomes a guest", () => {
    const auth = useAuthenticationStore(createPinia());
    auth.setLoginStatus({
      isKnown: true,
      userId: "a",
      isLoggedIn: true,
      credentials: {
        email: "a@example.com",
        phone: { lastTwoDigits: 12, countryCallingCode: "33" },
        rarimo: null,
      },
    });
    expect(auth.hasEmailVerification).toBe(true);
    expect(auth.hasStrongVerification).toBe(true);

    const { newLoginStatus } = auth.setLoginStatus({ isRegistered: false });

    expect(newLoginStatus).toMatchObject({
      userId: "a",
      isRegistered: false,
      isLoggedIn: false,
      credentials: { email: null, phone: null, rarimo: null },
    });
    expect(auth.hasEmailVerification).toBe(false);
    expect(auth.hasStrongVerification).toBe(false);
  });

  it("does not carry a login or credentials over to another user", () => {
    const auth = useAuthenticationStore(createPinia());
    auth.setLoginStatus({
      isKnown: true,
      userId: "a",
      isLoggedIn: true,
      credentials: { email: "a@example.com", phone: null, rarimo: null },
    });

    auth.setLoginStatus({ isKnown: true, userId: "b" });

    expect(auth.isGuest).toBe(true);
    expect(auth.isLoggedIn).toBe(false);
    expect(auth.credentials.email).toBeNull();
  });
});
