import { AxiosError, isAxiosError } from "axios";

const requestCodes = new Set<string>([
  AxiosError.ERR_NETWORK,
  AxiosError.ERR_BAD_REQUEST,
  AxiosError.ERR_BAD_RESPONSE,
  AxiosError.ERR_CANCELED,
  AxiosError.ECONNABORTED,
  AxiosError.ETIMEDOUT,
]);

// Messages and stacks may include the request URL, even without Axios config.
export function getErrorLogContext(error: unknown) {
  if (isAxiosError(error)) {
    const status = error.response?.status;
    return {
      name: "AxiosError",
      axiosCode:
        error.code && requestCodes.has(error.code) ? error.code : undefined,
      httpStatus:
        status !== undefined &&
        Number.isInteger(status) &&
        status >= 100 &&
        status <= 599
          ? status
          : undefined,
    };
  }
  return { name: error instanceof Error ? "Error" : "UnknownError" };
}
