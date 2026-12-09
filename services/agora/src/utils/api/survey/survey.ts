import type { RawAxiosRequestConfig } from "axios";
import { storeToRefs } from "pinia";
import {
  type ApiV1SurveyAnswerSavePostRequest,
  DefaultApiAxiosParamCreator,
  DefaultApiFactory,
} from "src/api";
import {
  Dto,
  type SurveyAnswerSaveResponse,
  type SurveyCompletionCountsResponse,
  type SurveyConfigDeleteResponse,
  type SurveyConfigUpdateResponse,
  type SurveyFormFetchResponse,
  type SurveyResponseWithdrawRequest,
  type SurveyResponseWithdrawResponse,
  type SurveyResultsAggregatedResponse,
  type SurveyStatusCheckResponse,
} from "src/shared/types/dto";
import type {
  AnalysisView,
  SurveyAnswerClientSubmission,
  SurveyConfig,
} from "src/shared/types/zod";
import { useAuthenticationStore } from "src/stores/authentication";
import { waitForAuthInitialization } from "src/utils/auth/waitForAuthInitialization";
import type { z } from "zod";

import { api } from "../client";
import type { AxiosErrorResponse, AxiosSuccessResponse } from "../common";
import { useCommonApi } from "../common";

export function useBackendSurveyApi() {
  const {
    buildEncodedUcan,
    createAxiosErrorResponse,
    createRawAxiosRequestConfig,
  } = useCommonApi();
  const { isGuestOrLoggedIn } = storeToRefs(useAuthenticationStore());

  async function createOptionalAuthConfig({
    url,
    options,
    signal,
  }: {
    url: string;
    options: RawAxiosRequestConfig;
    signal?: AbortSignal;
  }): Promise<RawAxiosRequestConfig> {
    await waitForAuthInitialization();

    if (isGuestOrLoggedIn.value) {
      const encodedUcan = await buildEncodedUcan(url, options);
      return createRawAxiosRequestConfig({ encodedUcan, signal });
    }

    return createRawAxiosRequestConfig({ signal });
  }

  async function fetchSurveyForm({
    conversationSlugId,
    signal,
  }: {
    conversationSlugId: string;
    signal?: AbortSignal;
  }): Promise<
    AxiosSuccessResponse<SurveyFormFetchResponse> | AxiosErrorResponse
  > {
    try {
      const params = { conversationSlugId };
      const { url, options } =
        await DefaultApiAxiosParamCreator().apiV1SurveyFormFetchPost(params);
      const response = await DefaultApiFactory(
        undefined,
        undefined,
        api
      ).apiV1SurveyFormFetchPost(
        params,
        await createOptionalAuthConfig({ url, options, signal })
      );

      return {
        status: "success",
        data: Dto.surveyFormFetchResponse.parse(response.data),
      };
    } catch (error) {
      return createAxiosErrorResponse(error);
    }
  }

  async function checkSurveyStatus({
    conversationSlugId,
    signal,
  }: {
    conversationSlugId: string;
    signal?: AbortSignal;
  }): Promise<
    AxiosSuccessResponse<SurveyStatusCheckResponse> | AxiosErrorResponse
  > {
    try {
      const params = { conversationSlugId };
      const { url, options } =
        await DefaultApiAxiosParamCreator().apiV1SurveyStatusCheckPost(params);
      const response = await DefaultApiFactory(
        undefined,
        undefined,
        api
      ).apiV1SurveyStatusCheckPost(
        params,
        await createOptionalAuthConfig({ url, options, signal })
      );

      return {
        status: "success",
        data: Dto.surveyStatusCheckResponse.parse(response.data),
      };
    } catch (error) {
      return createAxiosErrorResponse(error);
    }
  }

  async function saveSurveyAnswer({
    conversationSlugId,
    questionSlugId,
    expectedQuestionSemanticVersion,
    knownSurveyRevision,
    answer,
    skipEmailUpdateConsent,
    isCurrent,
  }: {
    conversationSlugId: string;
    questionSlugId: string;
    expectedQuestionSemanticVersion: number;
    knownSurveyRevision: number;
    answer: SurveyAnswerClientSubmission | null;
    skipEmailUpdateConsent: boolean;
    isCurrent: () => boolean;
  }): Promise<
    | AxiosSuccessResponse<SurveyAnswerSaveResponse>
    | AxiosErrorResponse
    | { status: "cancelled" }
  > {
    try {
      const params: ApiV1SurveyAnswerSavePostRequest = {
        conversationSlugId,
        questionSlugId,
        expectedQuestionSemanticVersion,
        knownSurveyRevision,
        answer,
        skipEmailUpdateConsent,
      };
      const { url, options } =
        await DefaultApiAxiosParamCreator().apiV1SurveyAnswerSavePost(params);
      const encodedUcan = await buildEncodedUcan(url, options);
      if (!isCurrent()) return { status: "cancelled" };
      const response = await DefaultApiFactory(
        undefined,
        undefined,
        api
      ).apiV1SurveyAnswerSavePost(
        params,
        createRawAxiosRequestConfig({ encodedUcan })
      );
      if (!isCurrent()) return { status: "cancelled" };

      return {
        status: "success",
        data: Dto.surveyAnswerSaveResponse.parse(response.data),
      };
    } catch (error) {
      if (!isCurrent()) return { status: "cancelled" };
      return createAxiosErrorResponse(error);
    }
  }

  async function withdrawSurveyResponse({
    conversationSlugId,
    projectId,
    expectedForm,
    skipEmailUpdateConsent,
    isCurrent,
  }: {
    conversationSlugId: string;
    projectId?: number | undefined;
    expectedForm: NonNullable<SurveyResponseWithdrawRequest["expectedForm"]>;
    skipEmailUpdateConsent: boolean;
    isCurrent: () => boolean;
  }): Promise<
    | AxiosSuccessResponse<SurveyResponseWithdrawResponse>
    | AxiosErrorResponse
    | { status: "cancelled" }
  > {
    try {
      const params = {
        conversationSlugId,
        expectedForm,
        skipEmailUpdateConsent,
      };
      if (projectId !== undefined) {
        const request = { projectId, activity: params };
        const { url, options } =
          await DefaultApiAxiosParamCreator().apiV1ProjectSurveyResponseWithdrawPost(
            request
          );
        const encodedUcan = await buildEncodedUcan(url, options);
        if (!isCurrent()) return { status: "cancelled" };
        const response = await DefaultApiFactory(
          undefined,
          undefined,
          api
        ).apiV1ProjectSurveyResponseWithdrawPost(
          request,
          createRawAxiosRequestConfig({ encodedUcan })
        );
        return {
          status: "success",
          data: Dto.surveyResponseWithdrawResponse.parse(response.data),
        };
      }
      const { url, options } =
        await DefaultApiAxiosParamCreator().apiV1SurveyResponseWithdrawPost(
          params
        );
      const encodedUcan = await buildEncodedUcan(url, options);
      if (!isCurrent()) return { status: "cancelled" };
      const response = await DefaultApiFactory(
        undefined,
        undefined,
        api
      ).apiV1SurveyResponseWithdrawPost(
        params,
        createRawAxiosRequestConfig({ encodedUcan })
      );

      return {
        status: "success",
        data: Dto.surveyResponseWithdrawResponse.parse(response.data),
      };
    } catch (error) {
      return createAxiosErrorResponse(error);
    }
  }

  async function updateSurveyConfig({
    conversationSlugId,
    surveyConfig,
  }: {
    conversationSlugId: string;
    surveyConfig: SurveyConfig;
  }): Promise<
    AxiosSuccessResponse<SurveyConfigUpdateResponse> | AxiosErrorResponse
  > {
    try {
      const params = Dto.surveyConfigUpdateRequest.parse({
        conversationSlugId,
        surveyConfig,
      } satisfies z.input<typeof Dto.surveyConfigUpdateRequest>);
      const url = "/api/v1/survey/config/update";
      const options = { method: "POST" };
      const encodedUcan = await buildEncodedUcan(url, options);
      const response = await api.post<unknown>(
        url,
        params,
        createRawAxiosRequestConfig({ encodedUcan })
      );

      return {
        status: "success",
        data: Dto.surveyConfigUpdateResponse.parse(response.data),
      };
    } catch (error) {
      return createAxiosErrorResponse(error);
    }
  }

  async function deleteSurveyConfig({
    conversationSlugId,
  }: {
    conversationSlugId: string;
  }): Promise<
    AxiosSuccessResponse<SurveyConfigDeleteResponse> | AxiosErrorResponse
  > {
    try {
      const params = { conversationSlugId };
      const { url, options } =
        await DefaultApiAxiosParamCreator().apiV1SurveyConfigDeletePost(params);
      const encodedUcan = await buildEncodedUcan(url, options);
      const response = await DefaultApiFactory(
        undefined,
        undefined,
        api
      ).apiV1SurveyConfigDeletePost(
        params,
        createRawAxiosRequestConfig({ encodedUcan })
      );

      return {
        status: "success",
        data: Dto.surveyConfigDeleteResponse.parse(response.data),
      };
    } catch (error) {
      return createAxiosErrorResponse(error);
    }
  }

  async function fetchSurveyResultsAggregated({
    conversationSlugId,
    analysisView,
    checkpointViewSnapshotId,
  }: {
    conversationSlugId: string;
    analysisView?: AnalysisView;
    checkpointViewSnapshotId?: number;
  }): Promise<
    AxiosSuccessResponse<SurveyResultsAggregatedResponse> | AxiosErrorResponse
  > {
    try {
      const params = Dto.surveyResultsAggregatedRequest.parse({
        conversationSlugId,
        analysisView,
        checkpointViewSnapshotId,
      } satisfies z.input<typeof Dto.surveyResultsAggregatedRequest>);
      const { url, options } =
        await DefaultApiAxiosParamCreator().apiV1SurveyResultsAggregatedPost(
          params
        );
      const config = await createOptionalAuthConfig({ url, options });
      const response = await DefaultApiFactory(
        undefined,
        undefined,
        api
      ).apiV1SurveyResultsAggregatedPost(params, config);

      return {
        status: "success",
        data: Dto.surveyResultsAggregatedResponse.parse(response.data),
      };
    } catch (error) {
      return createAxiosErrorResponse(error);
    }
  }

  async function fetchSurveyCompletionCounts({
    conversationSlugId,
  }: {
    conversationSlugId: string;
  }): Promise<
    AxiosSuccessResponse<SurveyCompletionCountsResponse> | AxiosErrorResponse
  > {
    try {
      const params = { conversationSlugId };
      const { url, options } =
        await DefaultApiAxiosParamCreator().apiV1SurveyCompletionCountsPost(
          params
        );
      const encodedUcan = await buildEncodedUcan(url, options);
      const response = await DefaultApiFactory(
        undefined,
        undefined,
        api
      ).apiV1SurveyCompletionCountsPost(
        params,
        createRawAxiosRequestConfig({ encodedUcan })
      );

      return {
        status: "success",
        data: Dto.surveyCompletionCountsResponse.parse(response.data),
      };
    } catch (error) {
      return createAxiosErrorResponse(error);
    }
  }

  return {
    fetchSurveyForm,
    checkSurveyStatus,
    saveSurveyAnswer,
    withdrawSurveyResponse,
    updateSurveyConfig,
    deleteSurveyConfig,
    fetchSurveyResultsAggregated,
    fetchSurveyCompletionCounts,
  };
}
