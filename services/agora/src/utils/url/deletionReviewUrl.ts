import type { SupportedDisplayLanguageCodes } from "src/shared/languages";
import { conversationLinkSlugIdSchema } from "src/shared/types/project-links";
import { processEnv } from "src/utils/processEnv";
import type { AnchorHTMLAttributes } from "vue";

function managementOrigin(): string {
  if (processEnv.VITE_MANAGEMENT_ORIGIN !== undefined) {
    return processEnv.VITE_MANAGEMENT_ORIGIN;
  }
  // build:dev also sets VITE_STAGING=true, but uses the local API.
  if (
    processEnv.NODE_ENV !== "production" ||
    /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/.test(
      processEnv.VITE_API_BASE_URL
    )
  ) {
    return "http://localhost:5173";
  }
  return processEnv.VITE_STAGING === "true"
    ? "https://staging.agoracitizen.network"
    : "https://www.agoracitizen.network";
}

// Legacy admin details only expose mutable slugs. Never put one in a
// management route that expects an immutable project or organization ID.
export function deletionReviewUrl({
  language,
  target,
}: {
  language: SupportedDisplayLanguageCodes;
  target: "project" | "organization" | { conversationSlugId: string };
}): string {
  const prefix = language === "en" ? "" : `/${language.toLowerCase()}`;
  const base = `${managementOrigin()}${prefix}`;
  if (target === "organization") return `${base}/organizations`;
  if (target !== "project") {
    const id = conversationLinkSlugIdSchema.safeParse(
      target.conversationSlugId
    );
    if (id.success) return `${base}/manage/conversation/${id.data}/settings`;
  }
  return `${base}/manage`;
}

export function deletionReviewLink(options: {
  language: SupportedDisplayLanguageCodes;
  target: "project" | "organization";
}) {
  return {
    href: deletionReviewUrl(options),
    target: "_blank",
    rel: "noopener noreferrer",
  } satisfies AnchorHTMLAttributes;
}
