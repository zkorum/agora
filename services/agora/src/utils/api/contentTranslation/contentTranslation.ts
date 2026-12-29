import { isAxiosError } from "axios";
import { DefaultApiAxiosParamCreator, DefaultApiFactory } from "src/api";
import { throwIfAborted } from "src/shared/browser/abort";
import type {
  ConversationContentFetchRequest,
  ProjectContentFetchRequest,
} from "src/shared/types/dto";
import { Dto } from "src/shared/types/dto";
import { TURNSTILE_CHALLENGE_REQUIRED } from "src/shared/types/turnstile";
import { parseRetryAfterMs } from "src/shared/utils/sseBackoff";
import { useAuthenticationStore } from "src/stores/authentication";
import { useLanguageStore } from "src/stores/language";
import type { z } from "zod";

import { api } from "../client";
import { useCommonApi } from "../common";
import { translationChallenge } from "./translationChallenge";

export type RequestContentTranslationParams = z.infer<
  typeof Dto.contentTranslationRequest
>;
export type ContentTranslationResponse = z.infer<
  typeof Dto.contentTranslationResponse
>;
export type ConversationContentFetchResponse = z.infer<
  typeof Dto.conversationContentFetchResponse
>;
export type ProjectContentFetchResponse = z.infer<
  typeof Dto.projectContentFetchResponse
>;

// Query errors are cached. Never retain the signed Axios config or its
// single-use Turnstile header, even when verification fails.
function translationFailure(error: unknown) {
  const status = isAxiosError(error) ? error.response?.status : undefined;
  const retryAfter = isAxiosError(error)
    ? error.response?.headers["retry-after"]
    : undefined;
  return Object.assign(new Error("Translation request failed"), {
    status,
    retryAfterMs:
      status === 429
        ? (parseRetryAfterMs({
            value: typeof retryAfter === "string" ? retryAfter : null,
            nowMs: Date.now(),
            maximumDelayMs: 60_000,
          }) ?? 60_000)
        : undefined,
    uncertain: isAxiosError(error) && (status === undefined || status >= 500),
  });
}

export function mappingRequestFailure(error: unknown) {
  if (typeof error !== "object" || !error) return "retry";
  if ("retryAfterMs" in error && typeof error.retryAfterMs === "number")
    return { retryAfterMs: error.retryAfterMs };
  return "uncertain" in error && error.uncertain ? "uncertain" : "retry";
}

export function useBackendContentTranslationApi() {
  const { buildEncodedUcan, createRawAxiosRequestConfig } = useCommonApi();
  const auth = useAuthenticationStore();
  const language = useLanguageStore();
  const endpoints = DefaultApiFactory(undefined, undefined, api);

  async function verified<T>({
    send,
    signal,
  }: {
    send: (token?: string) => Promise<T>;
    signal?: AbortSignal;
  }): Promise<T> {
    const userId = auth.userId;
    const locale = language.displayLanguage;
    try {
      return await send();
    } catch (error) {
      if (
        !signal ||
        signal.aborted ||
        userId !== auth.userId ||
        locale !== language.displayLanguage ||
        !isAxiosError(error) ||
        error.response?.status !== TURNSTILE_CHALLENGE_REQUIRED
      )
        throw translationFailure(error);
      const token = await translationChallenge(signal);
      throwIfAborted(signal);
      if (userId !== auth.userId || locale !== language.displayLanguage)
        throw translationFailure(error);
      try {
        return await send(token);
      } catch (failure) {
        throw translationFailure(failure);
      }
    }
  }

  async function requestMappingDescriptions({
    request,
    signal,
  }: {
    request: z.infer<typeof Dto.mappingDescriptionsRequest>;
    signal: AbortSignal;
  }) {
    const { url, options } =
      await DefaultApiAxiosParamCreator().apiV1ParticipantMappingDescriptionsRequestPost(
        request
      );
    const response = await verified({
      signal,
      send: async (token) => {
        const encodedUcan = await buildEncodedUcan(url, options);
        throwIfAborted(signal);
        return await endpoints.apiV1ParticipantMappingDescriptionsRequestPost(
          request,
          token,
          createRawAxiosRequestConfig({ encodedUcan, signal })
        );
      },
    });
    return Dto.mappingDescriptionsResponse.parse(response.data);
  }

  async function requestContentTranslation(
    params: RequestContentTranslationParams,
    signal?: AbortSignal
  ): Promise<ContentTranslationResponse> {
    const parsedParams = Dto.contentTranslationRequest.parse(params);
    const { url, options } =
      await DefaultApiAxiosParamCreator().apiV1ContentTranslationRequestPost(
        parsedParams
      );
    const response = await verified({
      signal,
      send: async (token) => {
        const encodedUcan = await buildEncodedUcan(url, options);
        return await endpoints.apiV1ContentTranslationRequestPost(
          parsedParams,
          token,
          createRawAxiosRequestConfig({ encodedUcan, signal })
        );
      },
    });

    return Dto.contentTranslationResponse.parse(response.data);
  }

  async function fetchConversationContent(
    params: ConversationContentFetchRequest,
    signal?: AbortSignal
  ): Promise<ConversationContentFetchResponse> {
    const parsedParams = Dto.conversationContentFetchRequest.parse(params);
    const { url, options } =
      await DefaultApiAxiosParamCreator().apiV1ConversationContentFetchPost(
        parsedParams
      );
    const response = await verified({
      signal,
      send: async (token) => {
        const encodedUcan = await buildEncodedUcan(url, options);
        return await endpoints.apiV1ConversationContentFetchPost(
          parsedParams,
          token,
          createRawAxiosRequestConfig({ encodedUcan, signal })
        );
      },
    });

    return Dto.conversationContentFetchResponse.parse(response.data);
  }

  async function fetchProjectContent(
    params: ProjectContentFetchRequest,
    signal?: AbortSignal
  ): Promise<ProjectContentFetchResponse> {
    const parsedParams = Dto.projectContentFetchRequest.parse(params);
    const { url, options } =
      await DefaultApiAxiosParamCreator().apiV1ProjectContentFetchPost(
        parsedParams
      );
    const response = await verified({
      signal,
      send: async (token) => {
        const encodedUcan = await buildEncodedUcan(url, options);
        return await endpoints.apiV1ProjectContentFetchPost(
          parsedParams,
          token,
          createRawAxiosRequestConfig({ encodedUcan, signal })
        );
      },
    });

    return Dto.projectContentFetchResponse.parse(response.data);
  }

  return {
    requestMappingDescriptions,
    requestContentTranslation,
    fetchConversationContent,
    fetchProjectContent,
  };
}
