import type { Locale } from "#lib/paraglide/runtime.js";

import { TURNSTILE_CHALLENGE_REQUIRED } from "../../../../shared/src/types/turnstile.js";
import { hasHttpStatus, isUncertainWrite } from "./api-request-error.js";
import type { ConversationPage } from "./conversation-page-query.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1ParticipantTranslationRequest } from "./generated/sdk.gen.js";
import type { PostApiV1ParticipantTranslationRequestData } from "./generated/types.gen.js";
import { retryAfterMs } from "./safe-read-retry.js";
import { boundedBallotRequest } from "./write-recovery.js";

type TranslationRequest = PostApiV1ParticipantTranslationRequestData["body"];
export type ParticipantTranslationSubject = TranslationRequest["subject"];
export type ReadingTranslation = NonNullable<ConversationPage["translation"]>;
export type ReadingText = NonNullable<ReadingTranslation["alternate"]>;
type TranslationFailure =
  "uncertain" | "challenge" | "rejected" | { kind: "limited"; retryAt: number };
export type TranslationOutcome = "pending" | "available" | TranslationFailure;

export function translationFailure({
  error,
  token,
}: {
  error: unknown;
  token?: string;
}): TranslationFailure {
  if (hasHttpStatus(error, 429)) {
    // The route's budget window is one minute. Proxies can omit the header.
    const delay = retryAfterMs(error) ?? 60_000;
    const now = Date.now();
    const retryAt = new Date(now + Math.max(1000, delay)).getTime();
    return {
      kind: "limited",
      retryAt: Number.isFinite(retryAt) ? retryAt : now + 60_000,
    };
  }
  if (!token && hasHttpStatus(error, TURNSTILE_CHALLENGE_REQUIRED))
    return "challenge";
  return isUncertainWrite(error) ? "uncertain" : "rejected";
}

// Neither acknowledgment nor a lost reply supplies displayable content.
// In both cases the reader must check the currently admitted page.
export async function requestParticipantTranslation({
  client,
  locale,
  body,
  token,
  signal,
}: {
  client: Client;
  locale: Locale;
  body: TranslationRequest;
  token?: string;
  signal: AbortSignal;
}): Promise<TranslationOutcome> {
  try {
    const { data } = await boundedBallotRequest({
      signal,
      request: (signal) =>
        postApiV1ParticipantTranslationRequest({
          client,
          signal,
          headers: {
            ...apiLanguageHeaders(locale),
            ...(token ? { "x-turnstile-token": token } : {}),
          },
          body,
          throwOnError: true,
        }),
    });
    return data.status;
  } catch (error) {
    return translationFailure({ error, token });
  }
}
