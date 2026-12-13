import {
  MAX_LENGTH_SEED_SUGGESTION_EXISTING_STATEMENT,
  MAX_SEED_SUGGESTION_EXISTING_STATEMENTS,
} from "../../../../shared/src/types/dto.js";
import { ApiRequestError } from "./api-request-error.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ConversationDraftMappingSeedSuggestionsGenerate,
  postApiV1ConversationDraftMappingSeedSuggestionsUse,
  postApiV1ConversationManagementMappingSeedSuggestionsGenerate,
  postApiV1ConversationManagementMappingSeedSuggestionsUse,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ConversationDraftMappingSeedSuggestionsGenerateResponse,
  PostApiV1ConversationDraftMappingSeedSuggestionsUseData,
  PostApiV1ConversationManagementMappingSeedSuggestionsUseData,
} from "./generated/types.gen.js";
import { retryDelayMs } from "./safe-read-retry.js";

export type MappingDraftSeedSuggestion = Extract<
  PostApiV1ConversationDraftMappingSeedSuggestionsGenerateResponse,
  { confident: true }
>["suggestions"][number] & { generationId: string };

export type MappingSuggestionTarget =
  | { draftSlugId: string; expectedRevision: number }
  | { conversationSlugId: string; expectedSourceVersion: string };

export async function generateMappingSeedSuggestions({
  client,
  target,
  editorText,
  history,
  token,
  signal,
}: {
  client: Client;
  target: MappingSuggestionTarget;
  editorText: string;
  history: readonly string[];
  token: string | undefined;
  signal: AbortSignal;
}) {
  const options = {
    client,
    signal,
    headers: token ? { "x-turnstile-token": token } : undefined,
    throwOnError: true as const,
  };
  const existingStatements = [editorText, ...history.slice().reverse()]
    .filter(Boolean)
    .slice(0, MAX_SEED_SUGGESTION_EXISTING_STATEMENTS)
    .map((text) =>
      text.slice(0, MAX_LENGTH_SEED_SUGGESTION_EXISTING_STATEMENT),
    );
  const { data } =
    "draftSlugId" in target
      ? await postApiV1ConversationDraftMappingSeedSuggestionsGenerate({
          ...options,
          body: { ...target, existingStatements },
        })
      : await postApiV1ConversationManagementMappingSeedSuggestionsGenerate({
          ...options,
          body: { ...target, existingStatements },
        });
  return data;
}

export async function reportMappingSeedSuggestionUse({
  client,
  body,
  onError,
}: {
  client: Client;
  body:
    | PostApiV1ConversationDraftMappingSeedSuggestionsUseData["body"]
    | PostApiV1ConversationManagementMappingSeedSuggestionsUseData["body"];
  onError: (error: unknown) => void;
}) {
  try {
    if ("conversationSlugId" in body)
      await postApiV1ConversationManagementMappingSeedSuggestionsUse({
        client,
        body,
        throwOnError: true,
      });
    else
      await postApiV1ConversationDraftMappingSeedSuggestionsUse({
        client,
        body,
        throwOnError: true,
      });
  } catch (error) {
    // Usage reporting is independent of the pending editor change.
    onError(error);
  }
}

export function seedSuggestionRetryDelay(error: unknown) {
  return error instanceof ApiRequestError &&
    error.failure.kind === "http" &&
    error.failure.retryAfter !== null
    ? retryDelayMs(error)
    : 0;
}
