import { DefaultApiAxiosParamCreator, DefaultApiFactory } from "src/api";
import {
  type ConversationEmailUpdateAudienceEstimateRequest,
  type ConversationEmailUpdateAudienceEstimateResponse,
  type ConversationEmailUpdateConfigurationRequest,
  type ConversationEmailUpdateConfigurationResponse,
  type ConversationEmailUpdateConfigurationUpdateRequest,
  type ConversationEmailUpdateConfigurationUpdateResponse,
  type ConversationEmailUpdateConversationSummaryRequest,
  type ConversationEmailUpdateConversationSummaryResponse,
  type ConversationEmailUpdateHistoryDetailRequest,
  type ConversationEmailUpdateHistoryDetailResponse,
  type ConversationEmailUpdateHistoryListRequestInput,
  type ConversationEmailUpdateHistoryListResponse,
  type ConversationEmailUpdatePreferenceConversationsRequest,
  type ConversationEmailUpdatePreferenceConversationsResponse,
  type ConversationEmailUpdatePreferencesRequestInput,
  type ConversationEmailUpdatePreferencesResponse,
  type ConversationEmailUpdatePreferenceUpdateRequest,
  type ConversationEmailUpdatePreferenceUpdateResponse,
  type ConversationEmailUpdateProjectSummaryRequest,
  type ConversationEmailUpdateProjectSummaryResponse,
  type ConversationEmailUpdateSendRequest,
  type ConversationEmailUpdateSendResponse,
  type ConversationEmailUpdateSendTestRequest,
  type ConversationEmailUpdateSendTestResponse,
  type ConversationEmailUpdateTestStatusRequest,
  type ConversationEmailUpdateTestStatusResponse,
  type ConversationEmailUpdateWorkspaceRequest,
  type ConversationEmailUpdateWorkspaceResponse,
  type ConversationOnboardingPreferenceSaveRequest,
  type ConversationOnboardingPreferenceSaveResponse,
  Dto,
} from "src/shared/types/dto";
import type { ParticipationRequestResult } from "src/utils/api/participation/requestResult";

import { api } from "../client";
import { useCommonApi } from "../common";

interface ResponseSchema<Response> {
  parse: (value: unknown) => Response;
}

export function useBackendConversationEmailUpdatesApi() {
  const { buildEncodedUcan, createRawAxiosRequestConfig } = useCommonApi();

  async function post<Response>({
    url,
    body,
    responseSchema,
    signal = undefined,
    timeoutMs = undefined,
  }: {
    url: string;
    body: object;
    responseSchema: ResponseSchema<Response>;
    signal?: AbortSignal;
    timeoutMs?: number;
  }): Promise<Response> {
    const options = { method: "POST" };
    const encodedUcan = await buildEncodedUcan(url, options);
    const requestConfig = createRawAxiosRequestConfig({ encodedUcan });
    const response = await api.post<unknown>(url, body, {
      ...requestConfig,
      signal,
      timeout: timeoutMs ?? requestConfig.timeout,
    });
    return responseSchema.parse(response.data);
  }

  function getWorkspace(
    request: ConversationEmailUpdateWorkspaceRequest
  ): Promise<ConversationEmailUpdateWorkspaceResponse> {
    return post({
      url: "/api/v1/conversation/email-update/workspace/get",
      body: Dto.conversationEmailUpdateWorkspaceRequest.parse(request),
      responseSchema: Dto.conversationEmailUpdateWorkspaceResponse,
    });
  }

  function prepareDraft(
    request: ReturnType<
      typeof Dto.conversationEmailUpdatePrepareDraftRequest.parse
    >
  ) {
    return post({
      url: "/api/v1/conversation/email-update/draft/prepare",
      body: Dto.conversationEmailUpdatePrepareDraftRequest.parse(request),
      responseSchema: Dto.conversationEmailUpdatePrepareDraftResponse,
    });
  }

  function cancelDraft(
    request: ReturnType<
      typeof Dto.conversationEmailUpdateCancelDraftRequest.parse
    >
  ) {
    return post({
      url: "/api/v1/conversation/email-update/draft/cancel",
      body: Dto.conversationEmailUpdateCancelDraftRequest.parse(request),
      responseSchema: Dto.conversationEmailUpdateCancelDraftResponse,
    });
  }

  function getHistoryPreview(
    request: ReturnType<typeof Dto.conversationEmailUpdatePreviewRequest.parse>
  ) {
    return post({
      url: "/api/v1/conversation/email-update/history/preview",
      body: Dto.conversationEmailUpdatePreviewRequest.parse(request),
      responseSchema: Dto.conversationEmailUpdatePreviewResponse,
    });
  }

  function getDevPreview(
    request: ReturnType<
      typeof Dto.conversationEmailUpdateDevPreviewRequest.parse
    >
  ) {
    return post({
      url: "/api/v1/conversation/email-update/dev/preview",
      body: Dto.conversationEmailUpdateDevPreviewRequest.parse(request),
      responseSchema: Dto.conversationEmailUpdatePreviewResponse,
    });
  }

  function getDevComparison(
    request: ReturnType<
      typeof Dto.conversationEmailUpdateDevComparisonRequest.parse
    >
  ) {
    return post({
      url: "/api/v1/conversation/email-update/dev/compare",
      body: Dto.conversationEmailUpdateDevComparisonRequest.parse(request),
      responseSchema: Dto.conversationEmailUpdateDevComparisonResponse,
    });
  }

  function listHistory(
    request: ConversationEmailUpdateHistoryListRequestInput
  ): Promise<ConversationEmailUpdateHistoryListResponse> {
    return post({
      url: "/api/v1/conversation/email-update/history/list",
      body: Dto.conversationEmailUpdateHistoryListRequest.parse(request),
      responseSchema: Dto.conversationEmailUpdateHistoryListResponse,
    });
  }

  function getHistoryDetail(
    request: ConversationEmailUpdateHistoryDetailRequest
  ): Promise<ConversationEmailUpdateHistoryDetailResponse> {
    return post({
      url: "/api/v1/conversation/email-update/history/detail",
      body: Dto.conversationEmailUpdateHistoryDetailRequest.parse(request),
      responseSchema: Dto.conversationEmailUpdateHistoryDetailResponse,
    });
  }

  function estimateAudience({
    request,
    signal,
  }: {
    request: ConversationEmailUpdateAudienceEstimateRequest;
    signal: AbortSignal;
  }): Promise<ConversationEmailUpdateAudienceEstimateResponse> {
    return post({
      url: "/api/v1/conversation/email-update/audience/estimate",
      body: Dto.conversationEmailUpdateAudienceEstimateRequest.parse(request),
      responseSchema: Dto.conversationEmailUpdateAudienceEstimateResponse,
      signal,
    });
  }

  function sendTest(
    request: ConversationEmailUpdateSendTestRequest
  ): Promise<ConversationEmailUpdateSendTestResponse> {
    return post({
      url: "/api/v1/conversation/email-update/test/send",
      body: Dto.conversationEmailUpdateSendTestRequest.parse(request),
      responseSchema: Dto.conversationEmailUpdateSendTestResponse,
    });
  }

  function getTestStatus({
    request,
    signal,
  }: {
    request: ConversationEmailUpdateTestStatusRequest;
    signal: AbortSignal;
  }): Promise<ConversationEmailUpdateTestStatusResponse> {
    return post({
      url: "/api/v1/conversation/email-update/test/status",
      body: Dto.conversationEmailUpdateTestStatusRequest.parse(request),
      responseSchema: Dto.conversationEmailUpdateTestStatusResponse,
      signal,
    });
  }

  function send(
    request: ConversationEmailUpdateSendRequest
  ): Promise<ConversationEmailUpdateSendResponse> {
    return post({
      url: "/api/v1/conversation/email-update/send",
      body: Dto.conversationEmailUpdateSendRequest.parse(request),
      responseSchema: Dto.conversationEmailUpdateSendResponse,
    });
  }

  function getPreferences(
    request: ConversationEmailUpdatePreferencesRequestInput
  ): Promise<ConversationEmailUpdatePreferencesResponse> {
    return post({
      url: "/api/v1/conversation/email-update/preferences/get",
      body: Dto.conversationEmailUpdatePreferencesRequest.parse(request),
      responseSchema: Dto.conversationEmailUpdatePreferencesResponse,
    });
  }

  function updatePreference(
    request: ConversationEmailUpdatePreferenceUpdateRequest
  ): Promise<ConversationEmailUpdatePreferenceUpdateResponse> {
    return post({
      url: "/api/v1/conversation/email-update/preferences/update",
      body: Dto.conversationEmailUpdatePreferenceUpdateRequest.parse(request),
      responseSchema: Dto.conversationEmailUpdatePreferenceUpdateResponse,
      timeoutMs: 15_000,
    });
  }

  function getPreferenceConversations(
    request: ConversationEmailUpdatePreferenceConversationsRequest
  ): Promise<ConversationEmailUpdatePreferenceConversationsResponse> {
    return post({
      url: "/api/v1/conversation/email-update/preferences/conversations/get",
      body: Dto.conversationEmailUpdatePreferenceConversationsRequest.parse(
        request
      ),
      responseSchema:
        Dto.conversationEmailUpdatePreferenceConversationsResponse,
    });
  }

  function getConfiguration(
    request: ConversationEmailUpdateConfigurationRequest
  ): Promise<ConversationEmailUpdateConfigurationResponse> {
    return post({
      url: "/api/v1/conversation/email-update/configuration/get",
      body: Dto.conversationEmailUpdateConfigurationRequest.parse(request),
      responseSchema: Dto.conversationEmailUpdateConfigurationResponse,
    });
  }

  function updateConfiguration(
    request: ConversationEmailUpdateConfigurationUpdateRequest
  ): Promise<ConversationEmailUpdateConfigurationUpdateResponse> {
    return post({
      url: "/api/v1/conversation/email-update/configuration/update",
      body: Dto.conversationEmailUpdateConfigurationUpdateRequest.parse(
        request
      ),
      responseSchema: Dto.conversationEmailUpdateConfigurationUpdateResponse,
    });
  }

  async function readOnboardingPreference({
    conversationSlugId,
    isCurrent,
  }: {
    conversationSlugId: string;
    isCurrent: () => boolean;
  }) {
    const params = Dto.participantOnboardingStatusRequest.parse({
      conversationSlugId,
    });
    const { url, options } =
      await DefaultApiAxiosParamCreator().apiV1ConversationParticipantOnboardingConsentReadPost(
        params
      );
    const encodedUcan = await buildEncodedUcan(url, options);
    if (!isCurrent()) return undefined;
    const response = await DefaultApiFactory(
      undefined,
      undefined,
      api
    ).apiV1ConversationParticipantOnboardingConsentReadPost(params, {
      ...createRawAxiosRequestConfig({ encodedUcan }),
      timeout: 15_000,
    });
    return Dto.participantOnboardingConsentReadResponse.parse(response.data);
  }

  async function saveOnboardingPreference({
    request,
    isCurrent,
  }: {
    request: ConversationOnboardingPreferenceSaveRequest;
    isCurrent: () => boolean;
  }): Promise<
    ParticipationRequestResult<ConversationOnboardingPreferenceSaveResponse>
  > {
    try {
      const params =
        Dto.conversationOnboardingPreferenceSaveRequest.parse(request);
      const { url, options } =
        await DefaultApiAxiosParamCreator().apiV1ConversationOnboardingPreferenceSavePost(
          params
        );
      const encodedUcan = await buildEncodedUcan(url, options);
      if (!isCurrent()) return { status: "cancelled" };
      const response = await DefaultApiFactory(
        undefined,
        undefined,
        api
      ).apiV1ConversationOnboardingPreferenceSavePost(params, {
        ...createRawAxiosRequestConfig({ encodedUcan }),
        timeout: 15_000,
      });
      if (!isCurrent()) return { status: "cancelled" };
      return {
        status: "completed",
        data: Dto.conversationOnboardingPreferenceSaveResponse.parse(
          response.data
        ),
      };
    } catch (error) {
      if (!isCurrent()) return { status: "cancelled" };
      throw error;
    }
  }

  function getConversationSummary(
    request: ConversationEmailUpdateConversationSummaryRequest
  ): Promise<ConversationEmailUpdateConversationSummaryResponse> {
    return post({
      url: "/api/v1/conversation/email-update/summary/get",
      body: Dto.conversationEmailUpdateConversationSummaryRequest.parse(
        request
      ),
      responseSchema: Dto.conversationEmailUpdateConversationSummaryResponse,
      timeoutMs: 15_000,
    });
  }

  function getProjectSummary(
    request: ConversationEmailUpdateProjectSummaryRequest
  ): Promise<ConversationEmailUpdateProjectSummaryResponse> {
    return post({
      url: "/api/v1/project/email-update/summary/get",
      body: Dto.conversationEmailUpdateProjectSummaryRequest.parse(request),
      responseSchema: Dto.conversationEmailUpdateProjectSummaryResponse,
    });
  }

  return {
    readOnboardingPreference,
    saveOnboardingPreference,
    prepareDraft,
    cancelDraft,
    getHistoryPreview,
    getDevPreview,
    getDevComparison,
    getWorkspace,
    listHistory,
    getHistoryDetail,
    estimateAudience,
    sendTest,
    getTestStatus,
    send,
    getPreferences,
    getPreferenceConversations,
    updatePreference,
    getConfiguration,
    updateConfiguration,
    getConversationSummary,
    getProjectSummary,
  };
}
