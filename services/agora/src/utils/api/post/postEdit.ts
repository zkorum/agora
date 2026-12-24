import { DefaultApiAxiosParamCreator, DefaultApiFactory } from "src/api";
import {
  Dto,
  type GetConversationForEditResponse,
  type UpdateConversationRequest,
  type UpdateConversationResponse,
} from "src/shared/types/dto";
import { isVueConversationType } from "src/utils/vueConversationType";
import type { z } from "zod";

import { api } from "../client";
import { useCommonApi } from "../common";
import { withSurveyWriteIns } from "../survey/withSurveyWriteIns";

export function useBackendPostEditApi() {
  const { buildEncodedUcan, createRawAxiosRequestConfig } = useCommonApi();

  async function getConversationForEdit(
    conversationSlugId: string
  ): Promise<GetConversationForEditResponse> {
    const params = {
      conversationSlugId,
      includeSeedRemovalPermission: true,
      includeProjectVisibility: true,
      includeSourceVersion: true,
    } satisfies z.input<typeof Dto.getConversationEditorRequest>;
    const { url, options } =
      await DefaultApiAxiosParamCreator().apiV1ConversationGetForEditPost(
        params
      );
    const encodedUcan = await buildEncodedUcan(url, options);

    const response = await DefaultApiFactory(
      undefined,
      undefined,
      api
    ).apiV1ConversationGetForEditPost(
      params,
      withSurveyWriteIns(createRawAxiosRequestConfig({ encodedUcan }))
    );

    const data = Dto.getConversationForEditResponse.parse(response.data);
    return data.success && !isVueConversationType(data.conversationTypeConfig)
      ? { success: false, reason: "not_found" }
      : data;
  }

  /**
   * Update an existing conversation
   */
  async function updateConversation(
    data: UpdateConversationRequest
  ): Promise<UpdateConversationResponse> {
    const payload = Dto.updateConversationRequest.parse(data);
    const url = "/api/v1/conversation/update";
    const options = { method: "POST" };
    const encodedUcan = await buildEncodedUcan(url, options);

    const response = await api.post<unknown>(
      url,
      payload,
      createRawAxiosRequestConfig({ encodedUcan })
    );

    return Dto.updateConversationResponse.parse(response.data);
  }

  async function refreshConversationMetadata({
    conversationSlugId,
    authenticated,
  }: {
    conversationSlugId: string;
    authenticated: boolean;
  }) {
    const url = "/api/v1/conversation/get";
    const request = Dto.getConversationRequest.parse({ conversationSlugId });
    const requestConfig = authenticated
      ? createRawAxiosRequestConfig({
          encodedUcan: await buildEncodedUcan(url, { method: "POST" }),
        })
      : undefined;
    const response = await api.post<unknown>(url, request, requestConfig);
    const parsed = Dto.getConversationResponse.parse(response.data);
    return parsed.status === "ready" &&
      isVueConversationType(parsed.conversationData.metadata)
      ? parsed.conversationData
      : undefined;
  }

  return {
    getConversationForEdit,
    updateConversation,
    refreshConversationMetadata,
  };
}
