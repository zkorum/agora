<script lang="ts">
  import { createQuery, replaceEqualDeep } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import { createPublicConversationPageClient } from "#lib/api/conversation-page-query.js";
  import { publishedSurveyOptions } from "#lib/api/published-activity-survey.js";
  import type { ManagedGatheringSeedChange } from "#lib/api/published-gathering.js";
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
  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import type { ConversationEditorSettings } from "$logic/agora/conversation-settings.js";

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
    seedChanges,
    dirty = false,
    discard,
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
    seedChanges?: readonly ManagedGatheringSeedChange[];
    dirty?: boolean;
    discard?: () => void;
    disabled?: boolean;
  } = $props();
  const session = getProjectManagementSession();
  const liveRefresh = getLiveRefresh();
  const visit = getActivityPreviewVisit();
  const kept = getPublishedPreviewSettings();
  const publicClient = createPublicConversationPageClient(globalThis.fetch);
  let gatheringSnapshot = $state.raw<{
    changes: typeof seedChanges;
    count: number;
  }>();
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
    gatheringSnapshot = undefined;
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
        if (!liveRefresh || (method !== "comparisons" && method !== "mapping"))
          return;
        function invalidate() {
          if (!active() || !retire) return;
          reset();
          retire();
        }
        const unsubscribe = liveRefresh.subscribe({
          conversationSlugId: slug,
          topic: buildRealtimeConversationTopic({ conversationSlugId: slug }),
          onReconnect: invalidate,
          onComparisonItems: invalidate,
          onSourceInvalidation(change) {
            // A replay gap also calls onReconnect.
            if (change) invalidate();
          },
          onReport(kind, configChanged) {
            if (kind === "visibility" || (kind === "survey" && configChanged))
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
      if (method === "gathering")
        gatheringSnapshot =
          projectedReport.kind === "gathering" && projectedReport.responses
            ? { changes: seedChanges, count: projectedReport.responses.length }
            : undefined;
      return $state.snapshot(
        previewReportInput({ collection, report: projectedReport }),
      );
    };
  }

  function projectAnalysis(
    report: PublishedPreviewAnalysis,
  ): PublishedPreviewAnalysis {
    const preference = kept.mappingPreference.current;
    if (
      report.kind === "mapping" &&
      closed &&
      preference?.expected.scope === "current_and_future"
    ) {
      // A staged switch cannot recalculate the public report. Preserve the
      // served mode and distinguish it from the choice being previewed.
      return { ...report, stagedInputMode: preference.inputMode };
    }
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
    if (
      report.kind !== "gathering" ||
      !report.responses ||
      !seedChanges?.length
    )
      return report;
    const changes = new Map(
      seedChanges.map((seed) => [seed.responseSlugId, seed.change]),
    );
    // Only project edits and removals onto the matching public seed version.
    const responses = report.responses.flatMap((row) => {
      const change = changes.get(row.responseSlugId);
      if (
        !row.isSeed ||
        !change ||
        change.action === "add" ||
        row.sourceVersion !== change.expectedSourceVersion
      )
        return [row];
      return change.action === "remove"
        ? []
        : [{ ...row, answers: change.answers }];
    });
    const publicIds = new Set(
      report.responses.map((row) => row.responseSlugId),
    );
    for (const [responseSlugId, change] of changes) {
      if (change.action === "add" && !publicIds.has(responseSlugId))
        responses.push({
          isSeed: true,
          responseSlugId,
          answers: change.answers,
        });
    }
    return { ...report, responses };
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
  // The failed read can recover before its siblings. Keep its Retry target
  // until the complete preview is ready to replace the message.
  let retryMessage = $state<string>();
  async function retry() {
    if (retryMessage) return;
    retryMessage = conflict
      ? m.mapping_draft_conflict()
      : m.authoring_action_failed();
    try {
      await Promise.all(
        reads.map((read) => read.refetch({ cancelRefetch: false })),
      );
    } finally {
      retryMessage = undefined;
    }
  }
  const recovery = $derived({
    loading: !!retryMessage || reads.some((read) => read.isFetching),
    retry,
  });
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
  const conflict = $derived.by(() => {
    const saved = context.data?.participation;
    const edit = kept.participation.current;
    return (
      !!(participant.data && !projected) ||
      !!(
        saved &&
        edit &&
        (replaceEqualDeep(edit.expected, saved.choice) !== edit.expected ||
          (edit.preferences !== undefined &&
            replaceEqualDeep(edit.preferences.expected, saved.preferences) !==
              edit.preferences.expected) ||
          (edit.preModeration &&
            edit.preModeration.expected !== saved.preModeration?.override))
      ) ||
      !!(
        kept.survey.current &&
        survey.data &&
        survey.data !== "unavailable" &&
        survey.data.version !== kept.survey.current.version
      )
    );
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
    if (participation.kind === "gathering") {
      if (!gatheringSnapshot || gatheringSnapshot.changes !== seedChanges)
        return;
      if (
        participationIssue({
          method: "gathering",
          count: gatheringSnapshot.count,
          allowSubmissions: participation.allowNewResponses,
        })
      )
        return m.authoring_gathering_min();
      return;
    }
    if (!projected.statementsComplete) return;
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
      reads.some((read) => read.isError)
    )
      return;
    const { project, participation: mode, emailUpdatesEnabled } = context.data;
    const stagedEmail =
      kept.participation.current?.preferences?.changes
        .conversationEmailUpdateEnabledOverride;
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
      isDirty: () => kept.dirty || dirty,
      discard: () => {
        kept.discard();
        discard?.();
      },
      getInput: () => input,
      connectAnalysis,
      getPreparation: () =>
        input
          ? reads.some((read) => read.isFetching)
            ? { kind: "refreshing" }
            : undefined
          : retryMessage || conflict
            ? {
                kind: "unavailable",
                message: retryMessage ?? m.mapping_draft_conflict(),
                recovery,
              }
            : !publicClient ||
                reads.some(
                  (query) =>
                    showReadRetry(query) ||
                    query.data === null ||
                    query.data === "unavailable",
                )
              ? {
                  kind: "unavailable",
                  message: m.authoring_action_failed(),
                  recovery,
                }
              : { kind: "loading" },
    }),
  );
</script>

{#if warning}
  <p role="status">{warning}</p>
{/if}
