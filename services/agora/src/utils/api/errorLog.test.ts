import { AxiosError, AxiosHeaders } from "axios";
import { describe, expect, it } from "vitest";

import { getErrorLogContext } from "./errorLog";

describe("getErrorLogContext", () => {
  it("omits Axios request configuration and authorization headers", () => {
    const error = new AxiosError(
      "Failed at /invite/private-token",
      AxiosError.ERR_NETWORK,
      {
        headers: new AxiosHeaders({ Authorization: "secret-ucan" }),
      }
    );

    const context = getErrorLogContext(error);

    expect(context).toEqual({
      name: "AxiosError",
      axiosCode: AxiosError.ERR_NETWORK,
      httpStatus: undefined,
    });
    expect(JSON.stringify(context)).not.toMatch(/secret-ucan|private-token/);
  });
});
