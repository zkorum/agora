import {
  type QueryClient,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";
import { getProjectBodyStatus } from "$logic/agora/project-rich-text.js";

import {
  finalizeSurveyEdit,
  projectSurveySchema,
  sameSurvey,
} from "../../../../shared/src/projectSurvey.js";
import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ProjectManagementSettingsDefaultsSave,
  postApiV1ProjectManagementSettingsGet,
  postApiV1ProjectManagementSettingsSave,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ProjectManagementSettingsDefaultsSaveData,
  PostApiV1ProjectManagementSettingsGetResponse,
  PostApiV1ProjectManagementSettingsSaveData,
} from "./generated/types.gen.js";
import {
  projectManagementListKey,
  projectManagementNavigationKey,
  projectManagementSettingsKey,
  removeUnavailableProjectFromLists,
} from "./project-management-cache.js";
import {
  clearUnavailableProjectAccess,
  projectManagementOverviewKey,
} from "./project-management-overview.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export type ProjectManagementSettings =
  PostApiV1ProjectManagementSettingsGetResponse;
export type SaveProjectManagementSettingsRequest =
  PostApiV1ProjectManagementSettingsSaveData["body"];
export type SaveProjectDefaultsRequest =
  PostApiV1ProjectManagementSettingsDefaultsSaveData["body"];

export const isProjectSettingsUnavailable = (error: unknown) =>
  hasHttpStatus(error, [401, 403, 404]);

export const isProjectSettingsConflict = (error: unknown) =>
  hasHttpStatus(error, 409);

export function clearUnavailableProjectSettings({
  cache,
  userId,
  projectManagementSlugId,
  readingQueryKey,
}: {
  cache: QueryClient;
  userId: string;
  projectManagementSlugId: string;
  readingQueryKey?: readonly unknown[];
}) {
  clearUnavailableProjectAccess({
    cache,
    userId,
    unavailable: (id) => id === projectManagementSlugId,
    readingQueryKey,
  });
  removeUnavailableProjectFromLists({ cache, userId, projectManagementSlugId });
}

export function projectManagementSettingsOptions({
  client,
  getUserId,
  onSessionError,
  projectManagementSlugId,
  locale,
}: {
  client: Client | undefined;
  getUserId: () => string | undefined;
  onSessionError: (error: unknown) => void;
  projectManagementSlugId: string;
  locale: Locale;
}) {
  const userId = getUserId();
  const headers = apiLanguageHeaders(locale);
  const projectKey = [
    projectManagementSettingsKey,
    userId,
    projectManagementSlugId,
  ];
  const queryKey = [...projectKey, headers["Accept-Language"]];
  return queryOptions({
    queryKey,
    queryFn:
      client && userId
        ? async ({
            client: cache,
            signal,
          }): Promise<ProjectManagementSettings | null> => {
            try {
              const { data } = await postApiV1ProjectManagementSettingsGet({
                client,
                headers,
                body: { projectManagementSlugId },
                signal,
                throwOnError: true,
              });
              signal.throwIfAborted();
              if (getUserId() !== userId) throw new SessionChangedError();
              return data;
            } catch (error) {
              if (signal.aborted || getUserId() !== userId) throw error;
              onSessionError(error);
              if (!isProjectSettingsUnavailable(error)) throw error;
              clearUnavailableProjectSettings({
                cache,
                userId,
                projectManagementSlugId,
                readingQueryKey: queryKey,
              });
              return null;
            }
          }
        : skipToken,
    // Reopen against Fastify even when the previous settings are still visible.
    staleTime: 0,
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
    ...safeReadRetry,
  });
}

export async function saveProjectManagementSettings({
  client,
  request,
  locale,
}: {
  client: Client;
  request: SaveProjectManagementSettingsRequest;
  locale: Locale;
}): Promise<ProjectManagementSettings> {
  const { data } = await postApiV1ProjectManagementSettingsSave({
    client,
    headers: apiLanguageHeaders(locale),
    body: request,
    throwOnError: true,
  });
  return data;
}

export async function saveProjectDefaults({
  client,
  request,
}: {
  client: Client;
  request: SaveProjectDefaultsRequest;
}) {
  const { data } = await postApiV1ProjectManagementSettingsDefaultsSave({
    client,
    body: request,
    throwOnError: true,
  });
  return data;
}

export function projectDefaultsMatch({
  settings,
  request,
}: {
  settings: ProjectManagementSettings;
  request: SaveProjectDefaultsRequest;
}) {
  const { dynamicTranslationEnabled, targetLanguageCodes } =
    request.languageSettings;
  return (
    settings.projectManagementSlugId === request.projectManagementSlugId &&
    settings.participationMode === request.participationMode &&
    (request.preModerationEnabled === undefined ||
      settings.preModerationEnabled === request.preModerationEnabled) &&
    settings.languageSettings.dynamicTranslationEnabled ===
      dynamicTranslationEnabled &&
    settings.languageSettings.targetLanguageCodes.length ===
      targetLanguageCodes.length &&
    targetLanguageCodes.every((code) =>
      settings.languageSettings.targetLanguageCodes.includes(code),
    )
  );
}

export async function refreshProjectManagementAfterSettingsSave({
  cache,
  userId,
  projectManagementSlugId,
}: {
  cache: QueryClient;
  userId: string;
  projectManagementSlugId: string;
}) {
  // These consumers resolve their display variants independently. Do not copy
  // the authored title into a localized overview or list.
  await Promise.all([
    // A survey-only write can commit after another facilitator has changed
    // the content edit token. Refresh even if the caller could not safely
    // replace its cached snapshot; other locales also share the definition.
    cache.invalidateQueries({
      queryKey: [projectManagementSettingsKey, userId, projectManagementSlugId],
    }),
    cache.invalidateQueries({
      queryKey: [projectManagementOverviewKey, userId, projectManagementSlugId],
    }),
    cache.invalidateQueries({
      queryKey: [
        projectManagementNavigationKey,
        userId,
        projectManagementSlugId,
      ],
    }),
    cache.invalidateQueries({ queryKey: [projectManagementListKey, userId] }),
    cache.invalidateQueries({
      queryKey: ["participant-project-page"],
      refetchType: "none",
    }),
  ]);
}

export function projectSettingsMatches({
  baseline,
  confirmed,
  requested,
}: {
  baseline?: ProjectManagementSettings;
  confirmed: ProjectManagementSettings;
  requested: SaveProjectManagementSettingsRequest;
}) {
  if (confirmed.projectManagementSlugId !== requested.projectManagementSlugId)
    return false;
  const { content, contact, surveyEdit } = requested;
  if (surveyEdit !== undefined) {
    if (baseline?.surveyRevision !== surveyEdit.expectedRevision) return false;
    const previous = projectSurveySchema.optional().parse(baseline.survey);
    const proposal = projectSurveySchema.nullable().parse(surveyEdit.survey);
    const expected =
      proposal === null
        ? undefined
        : projectSurveySchema.parse(
            finalizeSurveyEdit({
              confirmedSurvey: previous,
              survey: proposal,
            }),
          );
    const revision =
      surveyEdit.expectedRevision +
      Number(!sameSurvey({ previous, survey: expected }));
    if (
      confirmed.surveyRevision !== revision ||
      !sameSurvey({
        previous: projectSurveySchema.optional().parse(confirmed.survey),
        survey: expected,
      })
    )
      return false;
  }
  if (
    content !== undefined &&
    (confirmed.projectTitle !== content.projectTitle.trim() ||
      getProjectBodyStatus(confirmed.body).html !==
        getProjectBodyStatus(content.body).html)
  )
    return false;
  if (contact === undefined) return true;
  if (contact === null) return confirmed.contact === undefined;
  const saved = confirmed.contact;
  return (
    saved?.email === contact.email.trim().toLowerCase() &&
    saved.firstName === contact.firstName?.trim() &&
    saved.lastName === contact.lastName?.trim() &&
    saved.roleLabel === contact.roleLabel?.trim() &&
    saved.websiteUrl === contact.websiteUrl
  );
}
