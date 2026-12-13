import type { Locale } from "#lib/paraglide/runtime.js";
import { displayLanguageCode } from "$logic/shared/display-language.js";

import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import { postApiV1ContentTranslationRequest } from "./generated/sdk.gen.js";
import type {
  PostApiV1ContentTranslationRequestData,
  PostApiV1ContentTranslationRequestResponse,
  PostApiV1GatheringResponsesListResponse,
} from "./generated/types.gen.js";
import type { MappingOpinion } from "./mapping-vote.js";
import {
  translationFailure,
  type TranslationOutcome,
} from "./participant-translation.js";
import { readUncachedOutcome } from "./safe-read-retry.js";

type Request = PostApiV1ContentTranslationRequestData["body"];
export type ContributionSubject = Extract<
  Request["subject"],
  { kind: "opinion" | "ranking_item" | "gathering_response" }
>;
export type ContributionDisplay = Extract<
  | MappingOpinion["displayContent"]
  | PostApiV1GatheringResponsesListResponse["responses"][number]["displayContent"],
  { status: "available" }
>;
type Mode = ContributionDisplay["mode"];
type Outcome =
  | Exclude<TranslationOutcome, "available">
  | { kind: "available"; content: ContributionDisplay["content"] };

export function matchesContribution({
  subject,
  candidate,
}: {
  subject: ContributionSubject;
  candidate: Request["subject"];
}) {
  if (
    !("conversationSlugId" in candidate) ||
    !("sourceVersion" in candidate) ||
    candidate.conversationSlugId !== subject.conversationSlugId ||
    candidate.sourceVersion !== subject.sourceVersion
  )
    return false;
  switch (subject.kind) {
    case "opinion":
      return (
        candidate.kind === "opinion" &&
        candidate.opinionSlugId === subject.opinionSlugId
      );
    case "ranking_item":
      return (
        candidate.kind === "ranking_item" &&
        candidate.itemSlugId === subject.itemSlugId
      );
    case "gathering_response":
      return (
        candidate.kind === "gathering_response" &&
        candidate.responseSlugId === subject.responseSlugId
      );
  }
}

// initialMode is the server default, not the reader's explicit choice. Never
// fall back to a different subject, revision, language or variant.
function resolveVariant({
  data,
  subject,
  mode,
  targetLanguageCode,
}: {
  data: PostApiV1ContentTranslationRequestResponse;
  subject: ContributionSubject;
  mode: Mode;
  targetLanguageCode: Request["targetLanguageCode"];
}): Outcome {
  if (
    !data.success ||
    !matchesContribution({ subject, candidate: data.subject })
  )
    return "rejected";
  const { content } = data;
  if (content.sourceVersion !== subject.sourceVersion) return "rejected";
  if (content.kind === "translatable") {
    if (content.translation.targetLanguageCode !== targetLanguageCode)
      return "rejected";
    if (mode === "translated") {
      const { status } = content.translation;
      if (status === "pending" || status === "running") return "pending";
      if (status !== "completed") return "rejected";
    }
  }
  const variant =
    mode === "original"
      ? content.variants.original
      : content.kind === "translatable"
        ? content.variants.translated
        : undefined;
  if (!variant) return "rejected";
  if (subject.kind === "gathering_response" && "answers" in variant)
    return { kind: "available", content: variant };
  if (subject.kind !== "gathering_response" && "content" in variant)
    return { kind: "available", content: variant };
  return "rejected";
}

export async function requestContributionTranslation({
  client,
  subject,
  locale,
  mode,
  generate,
  token,
  signal,
}: {
  client: Client;
  subject: ContributionSubject;
  locale: Locale;
  mode: Mode;
  generate: boolean;
  token?: string;
  signal: AbortSignal;
}): Promise<Outcome> {
  const targetLanguageCode = displayLanguageCode(locale);
  const queue = generate && mode === "translated";
  async function send() {
    const { data } = await postApiV1ContentTranslationRequest({
      client,
      signal,
      cache: "no-store",
      headers: {
        ...apiLanguageHeaders(locale),
        ...(queue && token ? { "x-turnstile-token": token } : {}),
      },
      body: {
        subject,
        targetLanguageCode,
        requestMode: queue ? "queue_if_missing" : "read_existing",
      },
      throwOnError: true,
    });
    return data;
  }
  try {
    const data = queue
      ? await send()
      : await readUncachedOutcome({ signal, read: send });
    return resolveVariant({ data, subject, mode, targetLanguageCode });
  } catch (error) {
    return translationFailure({ error, token });
  }
}
