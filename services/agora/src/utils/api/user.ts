import {
  type ApiV1UserOpinionFetchPostRequest,
  DefaultApiAxiosParamCreator,
  DefaultApiFactory,
} from "src/api";
import type { GetUserProfileResponse } from "src/shared/types/dto";
import { Dto } from "src/shared/types/dto";
import type {
  ExtendedConversation,
  ExtendedOpinion,
} from "src/shared/types/zod";
import type { z } from "zod";

import { api } from "./client";
import { useCommonApi } from "./common";
import { getErrorLogContext } from "./errorLog";

export function useBackendUserApi() {
  const { buildEncodedUcan, createRawAxiosRequestConfig } = useCommonApi();

  async function fetchUserProfile(): Promise<
    GetUserProfileResponse | undefined
  > {
    try {
      const { url, options } =
        await DefaultApiAxiosParamCreator().apiV1UserProfileGetPost();
      const encodedUcan = await buildEncodedUcan(url, options);
      const response = await DefaultApiFactory(
        undefined,
        undefined,
        api
      ).apiV1UserProfileGetPost(createRawAxiosRequestConfig({ encodedUcan }));

      return Dto.getUserProfileResponse.parse({
        ...response.data,
        createdAt: new Date(response.data.createdAt),
      });
    } catch (e) {
      console.error("Failed to fetch user profile", getErrorLogContext(e));
      return undefined;
    }
  }

  async function fetchUserPosts(
    lastPostSlugId: string | undefined
  ): Promise<ExtendedConversation[] | null> {
    try {
      const params = Dto.fetchUserConversationsRequest.parse({
        lastConversationSlugId: lastPostSlugId,
        polisAndBwsOnly: true,
      } satisfies z.input<typeof Dto.fetchUserConversationsRequest>);

      const { url, options } =
        await DefaultApiAxiosParamCreator().apiV1UserConversationFetchPost(
          params
        );
      const encodedUcan = await buildEncodedUcan(url, options);
      const response = await DefaultApiFactory(
        undefined,
        undefined,
        api
      ).apiV1UserConversationFetchPost(
        params,
        createRawAxiosRequestConfig({ encodedUcan })
      );

      return Dto.fetchUserConversationsResponse.parse(response.data);
    } catch (e) {
      console.error(
        "Failed to fetch user conversations",
        getErrorLogContext(e)
      );
      return null;
    }
  }

  async function fetchUserComments(
    lastCommentSlugId: string | undefined
  ): Promise<ExtendedOpinion[] | null> {
    try {
      const params: ApiV1UserOpinionFetchPostRequest = {
        lastOpinionSlugId: lastCommentSlugId,
      };

      const { url, options } =
        await DefaultApiAxiosParamCreator().apiV1UserOpinionFetchPost(params);
      const encodedUcan = await buildEncodedUcan(url, options);
      const response = await DefaultApiFactory(
        undefined,
        undefined,
        api
      ).apiV1UserOpinionFetchPost(
        params,
        createRawAxiosRequestConfig({ encodedUcan })
      );

      return Dto.fetchUserOpinionsResponse.parse(response.data);
    } catch (e) {
      console.error("Failed to fetch user opinions", getErrorLogContext(e));
      return null;
    }
  }

  return { fetchUserProfile, fetchUserPosts, fetchUserComments };
}
