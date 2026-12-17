import { describe, expect, it } from "vitest";

import {
  getDisplayedContentStaleTime,
  getProjectContentQueryKey,
  isProjectTranslatedContentQueryKey,
} from "./projectContentQuery";

const sourceVersion = "00000000-0000-4000-8000-000000000001";

describe("project content query lifecycle", () => {
  it("keeps conversation authorization contexts in separate cache entries", () => {
    const projectQueryKey = getProjectContentQueryKey({
      projectSlug: "project",
      conversationSlugId: undefined,
      sourceVersion,
      mode: "translated",
      targetLanguageCode: "es",
      spokenLanguages: ["en"],
    });
    const conversationQueryKey = getProjectContentQueryKey({
      projectSlug: "project",
      conversationSlugId: "conversation",
      sourceVersion,
      mode: "translated",
      targetLanguageCode: "es",
      spokenLanguages: ["en"],
    });

    expect(projectQueryKey).not.toEqual(conversationQueryKey);
    expect(
      isProjectTranslatedContentQueryKey({
        queryKey: conversationQueryKey,
        projectSlug: "project",
        sourceVersion,
        targetLanguageCode: "es",
      })
    ).toBe(true);
  });

  it("keeps unfinished work stale so remounting checks for completion", () => {
    expect(getDisplayedContentStaleTime("not_requested")).toBe(0);
    expect(getDisplayedContentStaleTime("pending")).toBe(0);
    expect(getDisplayedContentStaleTime("running")).toBe(0);
    expect(getDisplayedContentStaleTime("available")).toBe(300_000);
    expect(getDisplayedContentStaleTime("failed")).toBe(300_000);
  });
});
