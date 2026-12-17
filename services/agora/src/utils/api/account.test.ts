import { AxiosError, AxiosHeaders } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useBackendAccountApi } from "./account";

const mocks = vi.hoisted(() => ({
  remove: vi.fn<() => Promise<{ data: unknown }>>(),
  outcome: vi.fn<() => Promise<{ data: unknown }>>(),
}));
vi.mock("src/api", () => ({
  DefaultApiAxiosParamCreator: () => ({
    apiV1UserDeletePost: () => ({ url: "/api/v1/user/delete", options: {} }),
  }),
  DefaultApiFactory: () => ({ apiV1UserDeletePost: mocks.remove }),
  UserApiAxiosParamCreator: () => ({
    apiV1UserDeleteOutcomePost: () => ({
      url: "/api/v1/user/delete/outcome",
      options: {},
    }),
  }),
  UserApiFactory: () => ({ apiV1UserDeleteOutcomePost: mocks.outcome }),
}));
vi.mock("src/stores/user", () => ({
  useUserStore: () => ({ loadUserProfile: vi.fn() }),
}));
vi.mock("src/composables/ui/useComponentI18n", () => ({
  useComponentI18n: () => ({ t: (key: string) => key }),
}));
vi.mock("../ui/notify", () => ({
  useNotify: () => ({ showNotifyMessage: vi.fn() }),
}));
vi.mock("../crypto/ucan/operation", () => ({
  buildAuthorizationHeader: () => ({ Authorization: "Bearer test" }),
  buildUcanForRequestWithDid: () => ({
    didWrite: "original",
    encodedUcan: "test",
  }),
}));
vi.mock("../query/client", () => ({ queryClient: {} }));
vi.mock("./client", () => ({ api: {} }));
vi.mock("./common", () => ({
  useCommonApi: () => ({ createRawAxiosRequestConfig: () => ({}) }),
}));

function conflict(data: unknown) {
  return new AxiosError("Conflict", "ERR_BAD_REQUEST", undefined, undefined, {
    data,
    status: 409,
    statusText: "Conflict",
    headers: {},
    config: { headers: new AxiosHeaders() },
  });
}

describe("account deletion API response", () => {
  beforeEach(() => {
    mocks.remove.mockReset();
    mocks.outcome.mockReset();
  });
  it("parses an accepted deletion", async () => {
    mocks.remove.mockResolvedValue({ data: { success: true } });
    expect(await useBackendAccountApi().deleteUserAccount()).toEqual({
      success: true,
      didWrite: "original",
    });
  });
  it("checks a lost reply on the signing device without replaying deletion", async () => {
    mocks.remove.mockRejectedValue(
      new AxiosError("Disconnected", "ERR_NETWORK")
    );
    mocks.outcome.mockResolvedValue({ data: { kind: "deleted" } });
    expect(await useBackendAccountApi().deleteUserAccount()).toEqual({
      success: true,
      didWrite: "original",
    });
    expect(mocks.remove).toHaveBeenCalledTimes(1);
  });
  it("turns the typed conflict into a refusal result", async () => {
    const result = { success: false, reason: "last_active_organization_admin" };
    mocks.remove.mockRejectedValue(conflict(result));
    expect(await useBackendAccountApi().deleteUserAccount()).toEqual(result);
  });
  it("does not mistake an unrelated conflict for an organization refusal", async () => {
    const error = conflict({ error: "Conflict", message: "Other failure" });
    mocks.remove.mockRejectedValue(error);
    await expect(useBackendAccountApi().deleteUserAccount()).rejects.toBe(
      error
    );
  });
  it("does not accept an empty or malformed successful response", async () => {
    mocks.remove.mockResolvedValue({ data: "" });
    mocks.outcome.mockResolvedValue({ data: { kind: "unconfirmed" } });
    await expect(useBackendAccountApi().deleteUserAccount()).rejects.toThrow();
  });
});
