import { z } from "zod";

import {
  countUnicodeCodePoints,
  hasVisiblePlainText,
  MAX_LENGTH_CONVERSATION_EMAIL_UPDATE,
  MAX_LENGTH_CONVERSATION_TITLE,
  removeNonDisplayControlCharacters,
} from "../../../../../shared/src/shared.js";
import type { CONVERSATION_EMAIL_UPDATE_SUBJECT_MAX_LENGTH } from "../../../../../shared/src/types/dto.js";

// Keep the subject limit aligned without loading the complete API DTO module
// into the browser. The project-scoped audience contract accepts 1–1,000 IDs.
export const EMAIL_UPDATE_SUBJECT_LIMIT =
  140 satisfies typeof CONVERSATION_EMAIL_UPDATE_SUBJECT_MAX_LENGTH;
export const EMAIL_UPDATE_ACTIVITY_LIMIT = 1_000;

interface TextValidation<Issue extends string> {
  readonly count: number;
  readonly issue: Issue | undefined;
}

export function validateEmailUpdateSubject(
  subject: string,
): TextValidation<"too-long" | "controls" | "required"> {
  const count = countUnicodeCodePoints(subject);
  if (count > EMAIL_UPDATE_SUBJECT_LIMIT) return { count, issue: "too-long" };
  if (
    removeNonDisplayControlCharacters(subject) !== subject ||
    /[\t\n\r\u2028\u2029]/u.test(subject)
  )
    return { count, issue: "controls" };
  return {
    count,
    issue: hasVisiblePlainText(subject) ? undefined : "required",
  };
}

export function validateEmailUpdateBody(
  body: string,
): TextValidation<"too-long" | "required"> {
  const count = countUnicodeCodePoints(body);
  if (count > MAX_LENGTH_CONVERSATION_EMAIL_UPDATE)
    return { count, issue: "too-long" };
  return { count, issue: hasVisiblePlainText(body) ? undefined : "required" };
}

export const emailUpdateActivitySchema = z
  .strictObject({
    id: z.uuid(),
    title: z.string().min(1).max(MAX_LENGTH_CONVERSATION_TITLE),
  })
  .readonly();
export type EmailUpdateActivitySnapshot = z.infer<
  typeof emailUpdateActivitySchema
>;

export interface EmailUpdateInput {
  readonly subject: string;
  readonly body: string;
  readonly activityIds: readonly string[];
}
