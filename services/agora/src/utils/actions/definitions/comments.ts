/**
 * Comment-specific action definitions
 * This file defines all available actions for comments/opinions
 */

import type { ContentAction, ContentActionContext } from "../core/types";

/**
 * Translation keys for comment actions
 */
interface CommentActionTranslations {
  report: string;
  delete: string;
  moderate: string;
  userReports: string;
  share: string;
}

/**
 * Get all available comment actions with their handlers and visibility logic
 */
interface CommentActionsParams {
  deleteCommentCallback: () => void | Promise<void>;
  reportCommentCallback: () => void;
  openUserReportsCallback: () => void | Promise<void>;
  moderateCommentCallback: () => void | Promise<void>;
  shareOpinionCallback: () => void | Promise<void>;
  translations: CommentActionTranslations;
  management: {
    edit: (() => void) | undefined;
    canDelete: boolean;
    canModerate: boolean;
    editLabel: string;
  };
}

export function getCommentActions({
  deleteCommentCallback,
  reportCommentCallback,
  openUserReportsCallback,
  moderateCommentCallback,
  shareOpinionCallback,
  translations,
  management,
}: CommentActionsParams): ContentAction[] {
  return [
    ...(management.edit === undefined
      ? []
      : [
          {
            id: "edit",
            label: management.editLabel,
            icon: "mdi-pencil",
            handler: management.edit,
            isVisible: () => true,
          } satisfies ContentAction,
        ]),
    {
      id: "share",
      label: translations.share,
      icon: "mdi-share",
      handler: shareOpinionCallback,
      isVisible: () => true,
    },
    {
      id: "moderate",
      label: translations.moderate,
      icon: "mdi-sword",
      handler: moderateCommentCallback,
      isVisible: (context: ContentActionContext) =>
        context.targetType === "comment" &&
        (context.isSiteModerator || management.canModerate) &&
        !context.isEmbeddedMode,
    },
    {
      id: "userReports",
      label: translations.userReports,
      icon: "mdi-account-alert",
      handler: openUserReportsCallback,
      isVisible: (context: ContentActionContext) =>
        context.targetType === "comment" &&
        (context.isSiteModerator || management.canModerate) &&
        !context.isEmbeddedMode,
    },
    {
      id: "report",
      label: translations.report,
      icon: "mdi-flag",
      handler: reportCommentCallback,
      isVisible: () => true,
    },
    {
      id: "delete",
      label: translations.delete,
      icon: "mdi-delete",
      variant: "destructive",
      handler: deleteCommentCallback,
      isVisible: () => management.canDelete,
    },
  ];
}

/**
 * Get filtered actions based on context
 */
export function getAvailableCommentActions({
  context,
  ...params
}: CommentActionsParams & { context: ContentActionContext }): ContentAction[] {
  const allActions = getCommentActions(params);

  return allActions.filter((action) => action.isVisible(context));
}
