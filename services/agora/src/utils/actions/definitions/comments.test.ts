import { describe, expect, it, vi } from "vitest";

import { getCommentActions } from "./comments";

function actions(edit: (() => void) | undefined) {
  return getCommentActions({
    deleteCommentCallback: vi.fn(),
    reportCommentCallback: vi.fn(),
    openUserReportsCallback: vi.fn(),
    moderateCommentCallback: vi.fn(),
    shareOpinionCallback: vi.fn(),
    translations: {
      report: "Report",
      delete: "Delete",
      moderate: "Moderate",
      userReports: "Reports",
      share: "Share",
    },
    management: {
      edit,
      canDelete: true,
      canModerate: false,
      editLabel: "Edit",
    },
  });
}

describe("statement edit actions", () => {
  it("omits editing when no editor is available, even if deletion is allowed", () => {
    expect(actions(undefined).some((action) => action.id === "edit")).toBe(
      false
    );
  });

  it("offers the supplied editor when editing is available", () => {
    const handler = vi.fn();
    expect(
      actions(handler).find((action) => action.id === "edit")?.handler
    ).toBe(handler);
  });
});
