import { DefaultApiAxiosParamCreator, DefaultApiFactory } from "src/api";
import { throwIfAborted } from "src/shared/browser/abort";
import { Dto } from "src/shared/types/dto";
import type { z } from "zod";

import { api } from "../client";
import { useCommonApi } from "../common";

export function useRankingItemModerationApi() {
  const { buildEncodedUcan, createRawAxiosRequestConfig } = useCommonApi();
  const params = DefaultApiAxiosParamCreator();
  const client = DefaultApiFactory(undefined, undefined, api);

  async function moderateItem({
    request,
    signal,
  }: {
    request: z.infer<typeof Dto.moderateRankingItemRequest>;
    signal: AbortSignal;
  }) {
    const operation = "apiV1PrioritizationComparisonsStatementsModeratePost";
    const { url, options } = await params[operation](request);
    const encodedUcan = await buildEncodedUcan(url, options);
    throwIfAborted(signal);
    await client[operation](
      request,
      createRawAxiosRequestConfig({ encodedUcan, signal })
    );
  }

  async function moderationHistory({
    request,
    signed,
    signal,
  }: {
    request: z.infer<typeof Dto.rankingItemModerationHistoryRequest>;
    signed: boolean;
    signal: AbortSignal;
  }) {
    const operation =
      "apiV1PrioritizationComparisonsStatementsModerationHistoryPost";
    const { url, options } = await params[operation](request);
    const encodedUcan = signed
      ? await buildEncodedUcan(url, options)
      : undefined;
    const response = await client[operation](
      request,
      createRawAxiosRequestConfig({ encodedUcan, signal })
    );
    return Dto.rankingItemModerationHistoryResponse.parse(response.data);
  }
  return { moderateItem, moderationHistory };
}
