import axios, { type AxiosError, isAxiosError } from "axios";
import { DefaultApiAxiosParamCreator } from "src/api";
import { observeMaintenance } from "src/shared/browser/maintenance";
import type { SupportedDisplayLanguageCodes } from "src/shared/languages";
import { detectInitialDisplayLanguage } from "src/utils/language";
import { processEnv } from "src/utils/processEnv";

import { getErrorLogContext } from "./errorLog";

// Create axios instances that can be imported
export const axiosInstance = axios;
export const api = axios.create({ baseURL: processEnv.VITE_API_BASE_URL });

export function setApiDisplayLanguage(
  language: SupportedDisplayLanguageCodes
): void {
  api.defaults.headers.common["Accept-Language"] = language;
}

let authRefreshAfterUnauthorizedPromise: Promise<void> | undefined;
let authCheckLoginStatusPathnamePromise: Promise<string> | undefined;

function isUnauthorizedAxiosError(
  error: unknown
): error is AxiosError<unknown> {
  return isAxiosError(error) && error.response?.status === 401;
}

function toError(error: unknown): Error {
  if (error instanceof Error) {
    return error;
  }

  return new Error(String(error));
}

async function getAuthCheckLoginStatusPathname(): Promise<string> {
  if (authCheckLoginStatusPathnamePromise !== undefined) {
    return await authCheckLoginStatusPathnamePromise;
  }

  authCheckLoginStatusPathnamePromise = (async () => {
    const { url } =
      await DefaultApiAxiosParamCreator().apiV1AuthCheckLoginStatusPost();
    return new URL(url, processEnv.VITE_API_BASE_URL).pathname;
  })();

  return await authCheckLoginStatusPathnamePromise;
}

async function isAuthCheckLoginStatusRequestUrl(url: string): Promise<boolean> {
  const requestPathname = new URL(url, processEnv.VITE_API_BASE_URL).pathname;
  return requestPathname === (await getAuthCheckLoginStatusPathname());
}

async function shouldRefreshAuthAfterUnauthorized(
  error: unknown
): Promise<boolean> {
  if (!isUnauthorizedAxiosError(error)) {
    return false;
  }

  const requestUrl = error.config?.url;
  return requestUrl === undefined
    ? true
    : !(await isAuthCheckLoginStatusRequestUrl(requestUrl));
}

async function refreshProfileInBackground(): Promise<void> {
  try {
    const { useUserStore } = await import("src/stores/user");
    await useUserStore().loadUserProfileMetadata();
  } catch (error) {
    console.error(
      "Failed to refresh profile after 401",
      getErrorLogContext(error)
    );
  }
}

async function refreshAuthStateAfterUnauthorizedRequest(): Promise<void> {
  if (authRefreshAfterUnauthorizedPromise !== undefined) {
    return await authRefreshAfterUnauthorizedPromise;
  }

  authRefreshAfterUnauthorizedPromise = (async () => {
    try {
      const { refreshAuthStateFromBackend } =
        await import("src/utils/auth/refreshAuthState");
      const result = await refreshAuthStateFromBackend();
      if (result.needsCacheRefresh) void refreshProfileInBackground();
    } catch (error) {
      console.error(
        "Failed to refresh auth state after 401",
        getErrorLogContext(error)
      );
    } finally {
      authRefreshAfterUnauthorizedPromise = undefined;
    }
  })();

  return await authRefreshAfterUnauthorizedPromise;
}

// Add request interceptor to include Accept-Language header
api.interceptors.request.use(
  (config) => {
    // Explicit request snapshots win over defaults. Before the store starts,
    // use the same parsed saved/browser preference as the initial UI.
    if (!config.headers.has("Accept-Language")) {
      config.headers.set(
        "Accept-Language",
        detectInitialDisplayLanguage({
          storedLanguage: localStorage.getItem("displayLanguage"),
        })
      );
    }

    // Bodyless generated POST requests need a supported Fastify content type.
    // Requests with bodies must let Axios infer their type and multipart boundary.
    if (config.method === "post" && config.data === undefined) {
      config.headers.setContentType("application/json", false);
    }

    return config;
  },
  function (error: unknown) {
    // Do something with request error
    return Promise.reject(toError(error));
  }
);

api.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    if (isAxiosError(error) && error.response?.status === 503) {
      observeMaintenance({
        status: error.response.status,
        marker: error.response.headers?.["x-agora-maintenance"],
        origin: processEnv.VITE_API_BASE_URL || "",
      });
    }
    if (await shouldRefreshAuthAfterUnauthorized(error)) {
      await refreshAuthStateAfterUnauthorizedRequest();
    }

    return Promise.reject(toError(error));
  }
);
