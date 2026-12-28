<script lang="ts">
  import { createQuery, replaceEqualDeep } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import { createPublicConversationPageClient } from "#lib/api/conversation-page-query.js";
  import { publishedSurveyOptions } from "#lib/api/published-activity-survey.js";
  import {
    createPublishedPreviewAnalysis,
    previewRestriction,
    type PublishedPreviewAnalysis,
  } from "#lib/api/published-preview-analysis.js";
  import {
    projectPreviewContent,
    publishedPreviewContentOptions,
  } from "#lib/api/published-preview-content.js";
  import { publishedPreviewContextOptions } from "#lib/api/published-preview-context.js";
  import {
    resultsVisibilityOptions,
    type VisibilityMethod,
  } from "#lib/api/results-visibility.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import type { ConversationEditorSettings } from "$logic/agora/conversation-settings.js";
  import { withSharingDefault } from "$logic/agora/draft-settings-review.js";

  import { participationIssue } from "../../../../../shared/src/participationRequirements.js";
  import { htmlToCountedText } from "../../../../../shared/src/richText.js";
  import { buildRealtimeConversationTopic } from "../../../../../shared/src/types/sse.js";
  import { activityPreviewInput } from "./activity-preview-input.js";
  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import { activitySurveyFromConfig } from "./activity-survey-config.js";
  import type { AuthoringContent } from "./conversation-authoring.js";
  import { getLiveRefresh } from "./live-refresh.js";
  import { practiceProject } from "./practice-project.js";
  import {
    previewReportInput,
    type ReadPreviewAnalysis,
  } from "./preview-report-input.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import { getPublishedPreviewSettings } from "./published-preview-settings.svelte.js";

  let {
    userId,
    conversationSlugId,
    baseline,
    settings,
    content,
    closed,
    method,
    preferredGroupCount,
    disabled = false,
  }: {
    userId: string;
    conversationSlugId: string;
    baseline: Parameters<typeof projectPreviewContent>[0]["baseline"];
    settings: ConversationEditorSettings;
    content: AuthoringContent;
    closed: boolean;
    method: VisibilityMethod;
    preferredGroupCount?: number | null;
    disabled?: boolean;
  } = $props();
  const session = getProjectManagementSession();
  const liveRefresh = getLiveRefresh();
  const visit = getActivityPreviewVisit();
  const kept = getPublishedPreviewSettings();
  const publicClient = createPublicConversationPageClient(globalThis.fetch);
  function connectAnalysis(signal: AbortSignal): ReadPreviewAnalysis {
    const owner = userId;
    const slug = conversationSlugId;
    const active = () =>
      !signal.aborted &&
      !!input &&
      session.userId === owner &&
      conversationSlugId === slug;
    if (!publicClient || !input) throw new Error("Preview unavailable");
    const collection = input.activity.collection;
    let retire: (() => void) | undefined;
    const read = createPublishedPreviewAnalysis({
      signal,
      client: publicClient,
      conversationSlugId,
      locale: getDisplayLocale(),
      method,
      visibility: kept.visibility.current?.value,
      preferredGroupCount,
      closed,
      registerInvalidation(reset) {
        if (!liveRefresh) return;
        function invalidate() {
          if (!active() || !retire) return;
          reset();
          retire();
        }
        const unsubscribe = liveRefresh.subscribe({
          conversationSlugId: slug,
          topic: buildRealtimeConversationTopic({ conversationSlugId: slug }),
          onReconnect: invalidate,
          onComparisonItems: method === "comparisons" ? invalidate : undefined,
          onSourceInvalidation(change) {
            if (change && method === "mapping") invalidate();
          },
          onReport(kind, configChanged) {
            if (
              kind === "visibility" ||
              (kind === "survey" && configChanged) ||
              (kind === "qv" && method === "qv")
            )
              invalidate();
          },
        });
        signal.addEventListener("abort", unsubscribe, { once: true });
      },
    });
    return async (checkpointId, invalidate) => {
      if (!active()) return { kind: "unavailable" };
      retire = invalidate;
      const report = await read(checkpointId);
      if (!active()) return { kind: "unavailable" };
      const projectedReport =
        report.kind === "checkpoint" ? report : projectAnalysis(report);
      return $state.snapshot(
        previewReportInput({ collection, report: projectedReport }),
      );
    };
  }

  function projectAnalysis(
    report: PublishedPreviewAnalysis,
  ): PublishedPreviewAnalysis {
    const plural = kept.plural.current?.draft;
    if (report.kind === "qv" && report.results.status === "ready" && plural) {
      const published = new Map(
        report.results.pluralRankings?.map((row) => [row.optionId, row]),
      );
      // A kept label/default can select an existing published calculation.
      // A new option has no participant result until it is calculated.
      const pluralRankings = plural.enabled
        ? plural.choices.flatMap((choice) => {
            const ranking =
              choice.kind === "existing"
                ? published.get(choice.optionId)
                : undefined;
            return ranking ? [{ ...ranking, label: choice.label }] : [];
          })
        : [];
      return {
        ...report,
        results: {
          ...report.results,
          pluralRankings,
          defaultPluralOptionId: pluralRankings.some(
            (row) => row.optionId === plural.defaultOptionId,
          )
            ? plural.defaultOptionId
            : undefined,
        },
      };
    }
    return report;
  }
  const scope = $derived({
    client: session.client,
    getUserId: () => session.userId,
    locale: getDisplayLocale(),
    onSessionError: session.reportSessionError,
  });
  const context = createQuery(() => ({
    ...publishedPreviewContextOptions({ ...scope, conversationSlugId, userId }),
    enabled: visit.open,
  }));
  const participant = createQuery(() => ({
    ...publishedPreviewContentOptions({
      client: publicClient,
      conversationSlugId,
      method,
      locale: scope.locale,
    }),
    enabled: visit.open,
  }));
  const survey = createQuery(() => ({
    ...publishedSurveyOptions({
      ...scope,
      userId,
      conversationSlugId,
      onDenied: () => {
        kept.survey.set(undefined);
      },
    }),
    enabled: visit.open,
    // Settings may have warmed this query. An unchanged refetch must still
    // release Preview even if the other reads finish after the survey.
    notifyOnChangeProps: "all",
  }));
  // Setup projects both restricted Gathering policies as "facilitators".
  const needsVisibility = $derived(
    settings.participation.kind === "gathering" &&
      settings.participation.gatheringMode === "new" &&
      settings.participation.responseVisibility === "facilitators" &&
      !kept.visibility.current,
  );
  const visibility = createQuery(() => ({
    ...resultsVisibilityOptions({ ...scope, conversationSlugId, method }),
    enabled: visit.open && needsVisibility,
    notifyOnChangeProps: "all",
  }));
  const reads = $derived([
    context,
    participant,
    survey,
    ...(needsVisibility ? [visibility] : []),
  ]);
  const projected = $derived(
    participant.data
      ? projectPreviewContent({
          participant: participant.data,
          baseline,
          staged: { ...settings, statements: content.statements },
          method,
        })
      : undefined,
  );
  const participationConflict = $derived.by(() => {
    const saved = context.data?.participation;
    const edit = kept.participation.current;
    const expected =
      edit?.preferences && withSharingDefault(edit.preferences.expected);
    return !!(
      saved &&
      edit &&
      (replaceEqualDeep(edit.expected, saved.choice) !== edit.expected ||
        (expected !== undefined &&
          replaceEqualDeep(expected, withSharingDefault(saved.preferences)) !==
            expected) ||
        (edit.preModeration &&
          edit.preModeration.expected !== saved.preModeration?.override))
    );
  });
  const surveyConflict = $derived(
    !!(
      kept.survey.current &&
      survey.data &&
      survey.data !== "unavailable" &&
      survey.data.version !== kept.survey.current.version
    ),
  );
  const contentConflict = $derived(!!participant.data && !projected);
  const conflict = $derived(
    contentConflict || participationConflict || surveyConflict,
  );
  const retryReads = $derived(
    reads.filter(
      (read) =>
        showReadRetry(read) ||
        read.data === null ||
        read.data === "unavailable" ||
        (read === context && participationConflict) ||
        (read === participant && contentConflict) ||
        (read === survey && surveyConflict),
    ),
  );
  const refreshing = $derived(reads.some((read) => read.isFetching));
  const recovery = $derived({
    loading: retryReads.some((read) => read.isFetching),
    retry() {
      for (const read of retryReads)
        void read.refetch({ cancelRefetch: false });
    },
  });
  // Only QV has the whole set in Setup. Other methods need a complete
  // participant Preview to warn; the server decides whether a save is valid.
  const warning = $derived.by(() => {
    if (visit.open || disabled) return;
    if (method === "qv")
      return participationIssue({
        method,
        count: content.statements.length,
        allowSubmissions: false,
      })
        ? m.authoring_qv_min()
        : undefined;
    if (
      conflict ||
      !projected ||
      !context.data ||
      reads.some((read) => !read.isSuccess || read.isFetching)
    )
      return;
    const { participation } = settings;
    if (participation.kind === "gathering" || !projected.statementsComplete)
      return;
    if (
      participationIssue({
        method: participation.kind === "polis" ? "polis" : "comparisons",
        count: projected.statements.length,
        allowSubmissions:
          participation.kind === "polis"
            ? participation.allowNewOpinions
            : participation.allowParticipantStatements,
      })
    ) {
      if (participation.kind === "polis") return m.authoring_mapping_min();
      return context.data.linkedGathering
        ? m.participant_comparison_not_enough_items()
        : m.authoring_comparison_min();
    }
  });
  const input = $derived.by(() => {
    if (
      !visit.open ||
      !context.data ||
      !projected ||
      !publicClient ||
      (needsVisibility && !visibility.data) ||
      conflict ||
      reads.some((read) => read.isError && !isTransientReadFailure(read.error))
    )
      return;
    const { project, participation: mode, emailUpdatesEnabled } = context.data;
    const staged = kept.participation.current?.preferences?.changes;
    const stagedEmail = staged?.conversationEmailUpdateEnabledOverride;
    const savedSurvey = survey.data;
    if (!savedSurvey || savedSurvey === "unavailable") return;
    const savedVisibility =
      kept.visibility.current?.expected ??
      (needsVisibility && visibility.data?.kind === "standalone"
        ? visibility.data.visibility
        : undefined);
    const choice = kept.participation.current?.choice ?? mode.choice;
    const { survey: activitySurvey, displays: activitySurveyDisplays } =
      kept.survey.current ??
      activitySurveyFromConfig({
        source: savedSurvey.surveyConfig,
        semanticVersions: savedSurvey.semanticVersions,
      });
    return activityPreviewInput({
      activitySurveyDisplays,
      settings: {
        ...settings,
        participation:
          settings.participation.kind === "gathering" &&
          savedVisibility === "while_closed" &&
          closed
            ? { ...settings.participation, responseVisibility: "everyone" }
            : settings.participation,
        title: projected.title,
        description: htmlToCountedText(projected.description),
        settings: {
          ...settings.settings,
          shareWhenClosed:
            staged?.shareWhenClosed ?? mode.preferences.shareWhenClosed ?? true,
          activitySurvey,
          emailUpdates: (
            stagedEmail === undefined
              ? emailUpdatesEnabled
              : (stagedEmail ?? mode.defaults.emailUpdatesEnabled)
          )
            ? "ask"
            : "off",
          authentication:
            choice.participationModeSettingsSource === "conversation_override"
              ? choice.participationMode
              : undefined,
        },
      },
      project: {
        ...practiceProject({
          project,
          authentication: mode.projectParticipationMode,
        }),
        projectTitle: participant.data?.projectTitle ?? project.title,
        credits: project.attributions.map(
          ({ displayName, imageUrl, ...credit }) => ({
            ...credit,
            name: displayName,
            image: imageUrl,
          }),
        ),
      },
      content: { ...content, statements: projected.statements },
      closed,
      linkedSource: undefined,
      linkedGathering: context.data.linkedGathering,
      manualStatementCount: content.statements.length,
      dir: getTextDirection(),
      publishedRestriction:
        previewRestriction({
          visibility: kept.visibility.current?.value,
          closed,
        }) ?? previewRestriction({ visibility: savedVisibility, closed }),
      preModerationEnabled:
        (kept.participation.current?.preModeration
          ? kept.participation.current.preModeration.override
          : mode.preModeration?.override) ??
        mode.preModeration?.projectDefault ??
        false,
    });
  });
  onDestroy(
    visit.register({
      isSupported: () => session.userId === userId,
      isAvailable: () => session.userId === userId && !disabled,
      isDirty: () => kept.dirty,
      discard() {
        kept.discard();
      },
      getInput: () => input,
      connectAnalysis,
      getRetryRefresh: () =>
        input && retryReads.length ? recovery : undefined,
      getPreparation: () =>
        input
          ? refreshing || retryReads.length
            ? { kind: "refreshing" }
            : undefined
          : !publicClient || retryReads.length
            ? {
                kind: "unavailable",
                message: conflict
                  ? m.mapping_draft_conflict()
                  : m.activity_preview_load_failed(),
                recovery: publicClient ? recovery : undefined,
              }
            : { kind: "loading" },
    }),
  );
</script>

{#if warning}
  <p role="status">{warning}</p>
{/if}
