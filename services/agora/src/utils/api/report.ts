import {
  type ApiV1ReportConversationCreatePostRequest,
  type ApiV1ReportOpinionCreatePostRequest,
  DefaultApiAxiosParamCreator,
  DefaultApiFactory,
} from "src/api";
import { useComponentI18n } from "src/composables/ui/useComponentI18n";
import type {
  UserReportExplanation,
  UserReportReason,
} from "src/shared/types/zod";

import { buildAuthorizationHeader } from "../crypto/ucan/operation";
import { useNotify } from "../ui/notify";
import { api } from "./client";
import { useCommonApi } from "./common";
import {
  type ReportApiTranslations,
  reportApiTranslations,
} from "./report.i18n";

export function useBackendReportApi() {
  const { buildEncodedUcan } = useCommonApi();

  const { showNotifyMessage } = useNotify();
  const { t } = useComponentI18n<ReportApiTranslations>(
    reportApiTranslations
  );

  async function createUserReportByPostSlugId(
    postSlugId: string,
    userReportReason: UserReportReason,
    userReportExplanation: UserReportExplanation
  ) {
    try {
      const params: ApiV1ReportConversationCreatePostRequest = {
        conversationSlugId: postSlugId,
        reportReason: userReportReason,
        reportExplanation:
          userReportExplanation?.length == 0
            ? undefined
            : userReportExplanation,
      };

      const { url, options } =
        await DefaultApiAxiosParamCreator().apiV1ReportConversationCreatePost(
          params
        );
      const encodedUcan = await buildEncodedUcan(url, options);
      await DefaultApiFactory(
        undefined,
        undefined,
        api
      ).apiV1ReportConversationCreatePost(params, {
        headers: {
          ...buildAuthorizationHeader(encodedUcan),
        },
      });
      showNotifyMessage(t("submittedReport"));
      return true;
    } catch (e) {
      console.error(e);
      showNotifyMessage(t("failedToSubmitPostReport"));
      return false;
    }
  }

  async function createUserReportByCommentSlugId(
    commentSlugId: string,
    userReportReason: UserReportReason,
    userReportExplanation: UserReportExplanation
  ) {
    try {
      const params: ApiV1ReportOpinionCreatePostRequest = {
        opinionSlugId: commentSlugId,
        reportReason: userReportReason,
        reportExplanation:
          userReportExplanation?.length == 0
            ? undefined
            : userReportExplanation,
      };

      const { url, options } =
        await DefaultApiAxiosParamCreator().apiV1ReportOpinionCreatePost(
          params
        );
      const encodedUcan = await buildEncodedUcan(url, options);
      await DefaultApiFactory(
        undefined,
        undefined,
        api
      ).apiV1ReportOpinionCreatePost(params, {
        headers: {
          ...buildAuthorizationHeader(encodedUcan),
        },
      });
      showNotifyMessage(t("submittedReport"));
      return true;
    } catch (e) {
      console.error(e);
      showNotifyMessage(t("failedToSubmitCommentReport"));
      return false;
    }
  }

  return {
    createUserReportByPostSlugId,
    createUserReportByCommentSlugId,
  };
}
