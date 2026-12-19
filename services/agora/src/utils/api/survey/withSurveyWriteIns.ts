import type { RawAxiosRequestConfig } from "axios";

// Older Vue builds reject additional fields on survey options and answers.
export function withSurveyWriteIns(
  config: RawAxiosRequestConfig
): RawAxiosRequestConfig {
  return {
    ...config,
    headers: { ...config.headers, "X-Agora-Survey-Write-Ins": "1" },
  };
}
