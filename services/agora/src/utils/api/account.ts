import { isAxiosError } from "axios";
import type { ApiV1UserUsernameUpdatePostRequest } from "src/api";
import {
  DefaultApiAxiosParamCreator,
  DefaultApiFactory,
  UserApiAxiosParamCreator,
  UserApiFactory,
} from "src/api";
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import { Dto } from "src/shared/types/dto";
import { useUserStore } from "src/stores/user";
import type { z } from "zod";

import {
  buildAuthorizationHeader,
  buildUcanForRequestWithDid,
} from "../crypto/ucan/operation";
import { queryClient } from "../query/client";
import { useNotify } from "../ui/notify";
import {
  type AccountApiTranslations,
  accountApiTranslations,
} from "./account.i18n";
import { api } from "./client";
import type { AxiosErrorResponse, AxiosSuccessResponse } from "./common";
import { useCommonApi } from "./common";
import { getErrorLogContext } from "./errorLog";

export function useBackendAccountApi() {
  const {
    buildEncodedUcan,
    createAxiosErrorResponse,
    createRawAxiosRequestConfig,
  } = useCommonApi();

  const { loadUserProfile } = useUserStore();

  const { showNotifyMessage } = useNotify();
  const { t } = useComponentI18n<AccountApiTranslations>(
    accountApiTranslations
  );

  type SubmitUsernameChangeSuccessResponse = AxiosSuccessResponse<boolean>;

  type SubmitUsernameChangeResponse =
    | SubmitUsernameChangeSuccessResponse
    | AxiosErrorResponse;

  async function submitUsernameChange(
    username: string,
    currentProfileUsername: string
  ): Promise<SubmitUsernameChangeResponse> {
    if (username == currentProfileUsername) {
      return {
        status: "success",
        data: true,
      };
    }

    try {
      const params: ApiV1UserUsernameUpdatePostRequest = {
        username: username,
      };

      const { url, options } =
        await DefaultApiAxiosParamCreator().apiV1UserUsernameUpdatePost(params);
      const encodedUcan = await buildEncodedUcan(url, options);
      await DefaultApiFactory(
        undefined,
        undefined,
        api
      ).apiV1UserUsernameUpdatePost(
        params,
        createRawAxiosRequestConfig({ encodedUcan: encodedUcan })
      );
      void queryClient.invalidateQueries({ queryKey: ["feed"] });
      await loadUserProfile();
      return {
        status: "success",
        data: true,
      };
    } catch (e) {
      return createAxiosErrorResponse(e);
    }
  }

  async function deleteUserAccount(): Promise<
    | { success: true; didWrite: string }
    | Extract<z.infer<typeof Dto.deleteUserAccountResponse>, { success: false }>
  > {
    const { url, options } =
      await DefaultApiAxiosParamCreator().apiV1UserDeletePost();
    const { encodedUcan, didWrite } = await buildUcanForRequestWithDid({
      keyAction: "get",
      pathname: url,
      method: options.method,
    });
    try {
      const response = await DefaultApiFactory(
        undefined,
        undefined,
        api
      ).apiV1UserDeletePost({
        headers: {
          ...buildAuthorizationHeader(encodedUcan),
        },
      });
      const result = Dto.deleteUserAccountResponse.parse(response.data);
      return result.success ? { success: true, didWrite } : result;
    } catch (error) {
      if (isAxiosError<unknown>(error) && error.response?.status === 409) {
        const result = Dto.deleteUserAccountResponse.safeParse(
          error.response.data
        );
        if (result.success && !result.data.success) return result.data;
      }
      if (
        isAxiosError<unknown>(error) &&
        error.response &&
        error.response.status >= 400 &&
        error.response.status < 500 &&
        error.response.status !== 408
      )
        throw error;
      // Only a signed read on the original device can settle a lost reply.
      const read =
        await UserApiAxiosParamCreator().apiV1UserDeleteOutcomePost();
      const proof = await buildUcanForRequestWithDid({
        keyAction: "get",
        pathname: read.url,
        method: read.options.method,
      });
      if (proof.didWrite !== didWrite) throw error;
      const outcome = await UserApiFactory(
        undefined,
        undefined,
        api
      ).apiV1UserDeleteOutcomePost(createRawAxiosRequestConfig(proof));
      if (
        Dto.readAccountDeletionOutcomeResponse.parse(outcome.data).kind ===
        "deleted"
      )
        return { success: true, didWrite };
      throw error;
    }
  }

  async function isUsernameInUse(username: string): Promise<boolean | null> {
    try {
      const params: ApiV1UserUsernameUpdatePostRequest = {
        username: username,
      };

      const response = await DefaultApiFactory(
        undefined,
        undefined,
        api
      ).apiV1AccountIsUsernameInUsePost(
        params,
        createRawAxiosRequestConfig({})
      );
      return Dto.isUsernameInUseResponse.parse(response.data);
    } catch (e) {
      console.error("Failed to check username", getErrorLogContext(e));
      showNotifyMessage(t("failedToCheckUsername"));
      return null;
    }
  }

  async function generateUnusedRandomUsername(): Promise<string | null> {
    try {
      const response = await DefaultApiFactory(
        undefined,
        undefined,
        api
      ).apiV1AccountGenerateUnusedRandomUsernamePost(
        createRawAxiosRequestConfig({})
      );
      return Dto.generateUnusedRandomUsernameResponse.parse(response.data);
    } catch (e) {
      console.error("Failed to generate username", getErrorLogContext(e));
      showNotifyMessage(t("failedToGenerateRandomUsername"));
      return null;
    }
  }

  return {
    deleteUserAccount,
    submitUsernameChange,
    isUsernameInUse,
    generateUnusedRandomUsername,
  };
}
