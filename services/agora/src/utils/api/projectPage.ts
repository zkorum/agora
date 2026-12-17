import type {
  AccessProjectDocumentRequest,
  AccessProjectDocumentResponse,
  FetchProjectConversationPageRequest,
  FetchProjectConversationPageResponse,
  FetchProjectPageActivitiesRequest,
  FetchProjectPageActivitiesResponse,
  FetchProjectPageRequest,
  FetchProjectPageResponse,
} from "src/shared/types/dto";
import { Dto } from "src/shared/types/dto";
import { buildAuthorizationHeader } from "src/utils/crypto/ucan/operation";

import { api } from "./client";
import { useCommonApi } from "./common";

export function useBackendProjectPageApi() {
  const { buildEncodedUcan } = useCommonApi();

  async function postWithOptionalAuth({
    url,
    params,
    authenticated,
  }: {
    url: string;
    params: object;
    authenticated: boolean;
  }) {
    if (!authenticated) {
      return await api.post<unknown>(url, params);
    }

    const encodedUcan = await buildEncodedUcan(url, { method: "POST" });
    return await api.post<unknown>(url, params, {
      headers: {
        ...buildAuthorizationHeader(encodedUcan),
      },
    });
  }

  async function fetchProjectPage({
    request,
    authenticated,
  }: {
    request: FetchProjectPageRequest;
    authenticated: boolean;
  }): Promise<FetchProjectPageResponse> {
    const params = Dto.fetchProjectPageRequest.parse({
      ...request,
      polisAndBwsOnly: true,
    });
    const response = await postWithOptionalAuth({
      url: "/api/v1/project/page/fetch",
      params,
      authenticated,
    });
    return Dto.fetchProjectPageResponse.parse(response.data);
  }

  async function fetchProjectPageActivities({
    request,
    authenticated,
  }: {
    request: FetchProjectPageActivitiesRequest;
    authenticated: boolean;
  }): Promise<FetchProjectPageActivitiesResponse> {
    const params = Dto.fetchProjectPageActivitiesRequest.parse({
      ...request,
      polisAndBwsOnly: true,
    });
    const response = await postWithOptionalAuth({
      url: "/api/v1/project/page/activities/fetch",
      params,
      authenticated,
    });
    return Dto.fetchProjectPageActivitiesResponse.parse(response.data);
  }

  async function fetchProjectConversationPage({
    request,
    authenticated,
  }: {
    request: FetchProjectConversationPageRequest;
    authenticated: boolean;
  }): Promise<FetchProjectConversationPageResponse> {
    const params = Dto.fetchProjectConversationPageRequest.parse({
      ...request,
      polisAndBwsOnly: true,
    });
    const response = await postWithOptionalAuth({
      url: "/api/v1/project/conversation/fetch",
      params,
      authenticated,
    });
    return Dto.fetchProjectConversationPageResponse.parse(response.data);
  }

  async function accessProjectDocument(
    request: AccessProjectDocumentRequest
  ): Promise<AccessProjectDocumentResponse> {
    const params = Dto.accessProjectDocumentRequest.parse(request);
    const url = "/api/v1/project/document/access";
    const response = await postWithOptionalAuth({
      url,
      params,
      authenticated: params.audience === "owner",
    });
    return Dto.accessProjectDocumentResponse.parse(response.data);
  }

  return {
    fetchProjectPage,
    fetchProjectPageActivities,
    fetchProjectConversationPage,
    accessProjectDocument,
  };
}
