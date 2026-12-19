import { createPinia } from "pinia";
import { describe, expect, it } from "vitest";

import { useAuthenticationStore } from "./authentication";

describe("partial login updates", () => {
  it("clears the active login when a known device becomes a guest", () => {
    const auth = useAuthenticationStore(createPinia());
    auth.setLoginStatus({ isKnown: true, userId: "a", isLoggedIn: true });

    const { newLoginStatus } = auth.setLoginStatus({ isRegistered: false });

    expect(newLoginStatus).toMatchObject({
      userId: "a",
      isRegistered: false,
      isLoggedIn: false,
    });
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
