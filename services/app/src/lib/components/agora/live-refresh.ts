import { createContext } from "svelte";

import type { ReportInvalidation } from "#lib/api/activity-report-cache.js";
import { createLiveRead } from "#lib/api/live-read.js";
import type { Locale } from "#lib/paraglide/runtime.js";
import { displayLanguageCode } from "$logic/shared/display-language.js";

import {
  buildContentTranslationTopic,
  buildRealtimeConversationTopic,
  projectTopic,
  type SSEContentTranslationUpdatedData,
  type SSEConversationAnalysisUpdatedData,
  type SSEConversationCommentStatsUpdatedData,
  type SSEConversationSettingsUpdatedData,
  type SSEEventDataByType,
  type SSENewOpinionData,
  zodSSEContentTranslationUpdatedData,
  zodSSEConversationAnalysisUpdatedData,
  zodSSEConversationSettingsUpdatedData,
  zodSSEEventDataByType,
  zodSSESubscriptionReadyData,
} from "../../../../../shared/src/types/sse.js";
import { parseRealtimeCursor } from "../../../../../shared/src/utils/realtimeCursor.js";
import { createTranslationRecovery } from "./translation-recovery.js";

const streamPath = "/api/v1/realtime/stream";
const maxTopics = 32;
const conversationParam = "conversationSlugId";
const mappingWakeup = zodSSEEventDataByType.conversation_comment_stats_updated
  .pick({ conversationSlugId: true })
  .strip();
const reportEvents = {
  conversation_ranking_stats_updated: "comparisons",
  comparison_items_updated: "comparisons",
  conversation_qv_calculation_updated: "qv",
  conversation_qv_stats_updated: "qv-stats",
  gathering_responses_updated: "gathering",
  conversation_survey_updated: "survey",
  conversation_results_visibility_updated: "visibility",
} as const;
type ReportEvent = (typeof reportEvents)[keyof typeof reportEvents];
type OpinionChange = SSEEventDataByType[
  "opinion_redacted" | "opinion_source_changed"];

interface TranslationSubscription {
  topic: string;
  onReconnect: () => void;
  onTranslation: (data: SSEContentTranslationUpdatedData) => void;
}

interface Subscription {
  topic: string;
  conversationSlugId: string;
  onReconnect: () => void;
  onGap?: () => void;
  onAnalysis?: (data: SSEConversationAnalysisUpdatedData) => void;
  onNewOpinion?: (data: SSENewOpinionData) => void;
  onOpinionStats?: (data: SSEConversationCommentStatsUpdatedData) => void;
  onVoteCounts?: (
    data: SSEEventDataByType["opinion_vote_counts_updated"] & {
      delivery: number | undefined;
    },
  ) => void;
  onSourceInvalidation?: (change?: OpinionChange) => void;
  onComparisonItems?: () => void;
  onSettings?: (data: SSEConversationSettingsUpdatedData) => void;
  onReport?: (kind: ReportEvent, configChanged?: boolean) => void;
}

function parseMessage(event: MessageEvent<string>): unknown {
  try {
    return JSON.parse(event.data);
  } catch {
    return undefined;
  }
}

interface Connection {
  listen: (
    kind: string,
    handler: (data: unknown, eventId: string) => void,
  ) => void;
}

// Native EventSource reconnects preserve Last-Event-ID. Only replace a closed
// source (e.g. HTTP 503), for which the browser will never retry on its own.
function connect({
  url,
  register,
  onReady,
  onDisconnect,
}: {
  url: URL;
  register: (connection: Connection) => void;
  onDisconnect?: () => void;
  onReady: (input: {
    topics: Set<string>;
    interrupted: boolean;
    gap: boolean;
  }) => void;
}) {
  const lifetime = new AbortController();
  let connection: EventSource | undefined;
  let interrupted = false;
  let retry: number | undefined;
  let delay = 1000;

  function open() {
    window.clearTimeout(retry);
    if (lifetime.signal.aborted) return;
    const source = new EventSource(url);
    connection = source;
    source.addEventListener("error", () => {
      if (connection !== source) return;
      interrupted = true;
      onDisconnect?.();
      if (source.readyState !== EventSource.CLOSED) return;
      connection = undefined;
      retry = window.setTimeout(resume, delay * (0.75 + Math.random() / 4));
      delay = Math.min(delay * 2, 30000);
    });
    source.addEventListener(
      "subscription_ready",
      (event: MessageEvent<string>) => {
        if (connection !== source) return;
        const result = zodSSESubscriptionReadyData.safeParse(
          parseMessage(event),
        );
        if (!result.success) return;
        delay = 1000;
        onReady({
          topics: new Set(result.data.topics),
          interrupted,
          gap: interrupted && !event.lastEventId,
        });
        interrupted = false;
      },
    );
    register({
      listen(kind, handler) {
        source.addEventListener(kind, (event: MessageEvent<string>) => {
          if (connection === source)
            handler(parseMessage(event), event.lastEventId);
        });
      },
    });
  }
  function resume() {
    if (!connection && navigator.onLine && !document.hidden) open();
  }
  window.addEventListener("online", resume, { signal: lifetime.signal });
  document.addEventListener("visibilitychange", resume, {
    signal: lifetime.signal,
  });
  open();
  return () => {
    lifetime.abort();
    window.clearTimeout(retry);
    connection?.close();
    connection = undefined;
  };
}

export function createLiveRefresh({
  getApiOrigin,
  onReportInvalidation,
}: {
  getApiOrigin: () => string | undefined;
  onReportInvalidation: (input: ReportInvalidation) => void;
}) {
  const subscriptions = new Set<Subscription>();
  let activitySlugs = new Set<string>();
  const translations = new Set<TranslationSubscription>();
  const recovery = createTranslationRecovery();
  let closeActivity: (() => void) | undefined;
  let closeTranslation: (() => void) | undefined;
  let translationTimer: number | undefined;
  let translationTopics = new Set<string>();
  let currentUrl: string | undefined;
  let scheduled = false;
  let disposed = false;

  function syncActivitySlugs() {
    const next = new Set(
      [...subscriptions].map(({ conversationSlugId }) => conversationSlugId),
    );
    // Let same-turn tab switches keep their stream. Once coverage ends,
    // Back can render cached results before a new stream is even ready.
    for (const conversationSlugId of activitySlugs) {
      if (!next.has(conversationSlugId))
        onReportInvalidation({ conversationSlugId, reason: "gap" });
    }
    activitySlugs = next;
  }

  function sync() {
    scheduled = false;
    if (disposed) return;
    syncActivitySlugs();
    if (typeof EventSource === "undefined") return;
    const origin = getApiOrigin();
    const topics = [...new Set([...subscriptions].map(({ topic }) => topic))]
      .slice(0, maxTopics)
      .sort();
    const url =
      origin && topics.length ? new URL(streamPath, origin) : undefined;
    if (url) {
      // Some conversation events are replayed by slug rather than topic row.
      // In particular, a current report reread cannot invalidate frozen text.
      if (activitySlugs.size === 1) {
        for (const slug of activitySlugs)
          url.searchParams.set(conversationParam, slug);
      }
      for (const topic of topics) url.searchParams.append("topic", topic);
    }
    if (currentUrl === url?.href) return;
    const previousUrl = currentUrl;
    closeActivity?.();
    closeActivity = undefined;
    currentUrl = url?.href;
    if (!url) return;

    const replaced = new Set(
      previousUrl ? new URL(previousUrl).searchParams.getAll("topic") : [],
    );
    closeActivity = connect({
      url,
      register: listenForActivity,
      onReady({ topics: ready, gap, interrupted }) {
        const gaps = new Set(
          [...ready].filter((topic) => gap || replaced.has(topic)),
        );
        invalidateGap(gaps);
        if (interrupted)
          for (const subscription of subscriptions)
            if (ready.has(subscription.topic) && !gaps.has(subscription.topic))
              subscription.onReconnect();
        replaced.clear();
      },
    });
  }

  function invalidateGap(topics: Set<string>) {
    const slugs = new Set<string>();
    for (const subscription of subscriptions) {
      if (!topics.has(subscription.topic)) continue;
      slugs.add(subscription.conversationSlugId);
      subscription.onSourceInvalidation?.();
    }
    for (const conversationSlugId of slugs)
      onReportInvalidation({ conversationSlugId, reason: "gap" });
    for (const subscription of subscriptions)
      if (topics.has(subscription.topic))
        (subscription.onGap ?? subscription.onReconnect)();
  }

  function listenForActivity({ listen }: Connection) {
    // An older or incomplete payload can wake an authoritative read, but
    // must never supply counters, vote counts or a selection directly.
    function incompleteMappingUpdate(input: unknown) {
      const target = mappingWakeup.safeParse(input);
      if (!target.success) return;
      for (const subscription of subscriptions)
        if (
          subscription.conversationSlugId === target.data.conversationSlugId &&
          (subscription.onOpinionStats || subscription.onAnalysis)
        )
          subscription.onReconnect();
    }
    listen("new_opinion", (input) => {
      const result = zodSSEEventDataByType.new_opinion.safeParse(input);
      if (!result.success) return;
      for (const subscription of subscriptions)
        if (subscription.conversationSlugId === result.data.conversationSlugId)
          subscription.onNewOpinion?.(result.data);
    });
    listen("conversation_comment_stats_updated", (input, eventId) => {
      const result =
        zodSSEEventDataByType.conversation_comment_stats_updated.safeParse(
          input,
        );
      if (!result.success) {
        incompleteMappingUpdate(input);
        return;
      }
      for (const subscription of subscriptions) {
        if (subscription.conversationSlugId !== result.data.conversationSlugId)
          continue;
        subscription.onOpinionStats?.(result.data);
        if (result.data.opinionVoteCounts.length)
          subscription.onVoteCounts?.({
            ...result.data,
            delivery: parseRealtimeCursor(eventId),
          });
      }
    });
    listen("opinion_vote_counts_updated", (input, eventId) => {
      const result =
        zodSSEEventDataByType.opinion_vote_counts_updated.safeParse(input);
      if (!result.success) return;
      for (const subscription of subscriptions)
        if (subscription.conversationSlugId === result.data.conversationSlugId)
          subscription.onVoteCounts?.({
            ...result.data,
            delivery: parseRealtimeCursor(eventId),
          });
    });
    listen("conversation_analysis_updated", (data) => {
      const result = zodSSEConversationAnalysisUpdatedData.safeParse(data);
      if (!result.success) {
        incompleteMappingUpdate(data);
        return;
      }
      const topic = buildRealtimeConversationTopic(result.data);
      for (const subscription of subscriptions) {
        if (subscription.topic === topic)
          subscription.onAnalysis?.(result.data);
      }
    });
    listen("conversation_settings_updated", (data) => {
      const result = zodSSEConversationSettingsUpdatedData.safeParse(data);
      if (!result.success) return;
      const topic = buildRealtimeConversationTopic(result.data);
      for (const subscription of subscriptions) {
        if (subscription.topic === topic)
          subscription.onSettings?.(result.data);
      }
    });
    function listenForReportEvent(kind: keyof typeof reportEvents) {
      listen(kind, (data) => {
        const result = zodSSEEventDataByType[kind].safeParse(data);
        if (!result.success) return;
        const topic = buildRealtimeConversationTopic(result.data);
        if (
          kind === "conversation_results_visibility_updated" ||
          kind === "comparison_items_updated"
        ) {
          if (
            ![...subscriptions].some(
              (subscription) => subscription.topic === topic,
            )
          )
            return;
          onReportInvalidation({
            conversationSlugId: result.data.conversationSlugId,
            reason:
              kind === "comparison_items_updated"
                ? "comparisons"
                : "visibility",
          });
        }
        for (const subscription of subscriptions) {
          if (subscription.topic === topic) {
            if (
              kind === "comparison_items_updated" &&
              subscription.onComparisonItems
            ) {
              subscription.onComparisonItems();
              continue;
            }
            subscription.onReport?.(
              reportEvents[kind],
              "configChanged" in result.data &&
                result.data.configChanged === true,
            );
          }
        }
      });
    }
    listenForReportEvent("conversation_ranking_stats_updated");
    listenForReportEvent("comparison_items_updated");
    listenForReportEvent("conversation_qv_calculation_updated");
    listenForReportEvent("conversation_qv_stats_updated");
    listenForReportEvent("gathering_responses_updated");
    listenForReportEvent("conversation_survey_updated");
    listenForReportEvent("conversation_results_visibility_updated");
    for (const kind of [
      "opinion_source_changed",
      "opinion_redacted",
    ] as const) {
      listen(kind, (input) => {
        const result = zodSSEEventDataByType[kind].safeParse(input);
        if (result.success) {
          const data = result.data;
          const topic = buildRealtimeConversationTopic(data);
          if (
            ![...subscriptions].some(
              (subscription) => subscription.topic === topic,
            )
          )
            return;
          onReportInvalidation({
            conversationSlugId: data.conversationSlugId,
            reason: "mapping",
          });
          for (const subscription of subscriptions) {
            if (subscription.topic === topic)
              subscription.onSourceInvalidation?.(data);
          }
        }
      });
    }
    listen("resync_required", (data) => {
      if (!zodSSEEventDataByType.resync_required.safeParse(data).success)
        return;
      invalidateGap(new Set([...subscriptions].map(({ topic }) => topic)));
    });
  }

  // Translation interest can change several times during a single page read.
  // Never replace the activity stream or lose its durable cursor for it.
  function syncTranslations() {
    translationTimer = undefined;
    const origin = getApiOrigin();
    if (!origin || disposed) return;
    const topics = new Set([...translations].map(({ topic }) => topic));
    const next = [...topics].slice(0, maxTopics);
    // Keep the bounded public topic set as cards finish. Only current
    // listeners receive events; a newly eligible overflow topic still
    // replaces the stream, and the last unsubscribe closes it immediately.
    if (next.every((topic) => translationTopics.has(topic))) return;
    closeTranslation?.();
    translationTopics = new Set(next);
    const url = new URL(streamPath, origin);
    for (const topic of next) url.searchParams.append("topic", topic);
    function recheck(ready: Set<string>) {
      for (const subscription of translations)
        if (ready.has(subscription.topic)) subscription.onReconnect();
    }
    closeTranslation = connect({
      url,
      onReady({ topics: ready, interrupted }) {
        // The first bounded check covers completions before subscription.
        if (interrupted) recheck(ready);
      },
      register({ listen }) {
        listen("resync_required", (data) => {
          if (zodSSEEventDataByType.resync_required.safeParse(data).success)
            recheck(translationTopics);
        });
        listen("content_translation_updated", (data) => {
          const result = zodSSEContentTranslationUpdatedData.safeParse(data);
          if (!result.success || !("conversationSlugId" in result.data.subject))
            return;
          const topic = buildContentTranslationTopic({
            conversationSlugId: result.data.subject.conversationSlugId,
            targetLanguageCode: result.data.targetLanguageCode,
          });
          for (const subscription of translations)
            if (subscription.topic === topic)
              subscription.onTranslation(result.data);
        });
      },
    });
  }

  function scheduleTranslations() {
    if (disposed || typeof EventSource === "undefined") return;
    if (translations.size === 0) {
      window.clearTimeout(translationTimer);
      translationTimer = undefined;
      closeTranslation?.();
      closeTranslation = undefined;
      translationTopics.clear();
    } else {
      translationTimer ??= window.setTimeout(syncTranslations, 160);
    }
  }

  function schedule() {
    if (scheduled || disposed) return;
    scheduled = true;
    queueMicrotask(sync);
  }

  return {
    recovery,
    subscribeProject({
      sourceVersion,
      onRefresh,
      onStats,
    }: {
      sourceVersion: string;
      onRefresh: () => void;
      onStats: (data: SSEEventDataByType["project_stats_updated"]) => void;
    }) {
      const origin = getApiOrigin();
      if (!origin || disposed || typeof EventSource === "undefined")
        return () => undefined;
      const topic = projectTopic(sourceVersion);
      const url = new URL(streamPath, origin);
      url.searchParams.set("topic", topic);
      let fallback: number | undefined;
      function disconnected() {
        fallback ??= window.setInterval(() => {
          if (!document.hidden && navigator.onLine) onRefresh();
        }, 60_000);
      }
      disconnected();
      const close = connect({
        url,
        onDisconnect: disconnected,
        onReady({ topics, interrupted }) {
          if (!topics.has(topic)) return;
          window.clearInterval(fallback);
          fallback = undefined;
          if (interrupted) onRefresh();
        },
        register({ listen }) {
          listen("project_stats_updated", (data) => {
            const update =
              zodSSEEventDataByType.project_stats_updated.safeParse(data).data;
            if (update?.sourceVersion === sourceVersion) onStats(update);
          });
          listen("project_changed", (data) => {
            if (
              zodSSEEventDataByType.project_changed.safeParse(data).data
                ?.sourceVersion === sourceVersion
            )
              onRefresh();
          });
          listen("resync_required", onRefresh);
        },
      });
      return () => {
        window.clearInterval(fallback);
        close();
      };
    },
    subscribeTranslation(subscription: TranslationSubscription) {
      translations.add(subscription);
      scheduleTranslations();
      return () => {
        translations.delete(subscription);
        scheduleTranslations();
      };
    },
    subscribe(input: Subscription) {
      const subscription = { ...input };
      subscriptions.add(subscription);
      schedule();
      return () => {
        subscriptions.delete(subscription);
        schedule();
      };
    },
    dispose() {
      disposed = true;
      subscriptions.clear();
      syncActivitySlugs();
      translations.clear();
      window.clearTimeout(translationTimer);
      closeActivity?.();
      closeTranslation?.();
      recovery.dispose();
    },
  };
}

const [readLiveRefresh, provideLiveRefresh, hasLiveRefresh] =
  createContext<ReturnType<typeof createLiveRefresh>>();
export { provideLiveRefresh };
export function getLiveRefresh() {
  return hasLiveRefresh() ? readLiveRefresh() : undefined;
}

export function subscribeToReport({
  liveRefresh,
  conversationSlugId,
  method,
  surveyLocale,
  refresh,
  onGap,
  onVisibilityChange,
  onQvStats,
  onComparisonItems,
}: {
  liveRefresh: ReturnType<typeof getLiveRefresh>;
  conversationSlugId: string;
  method: Exclude<ReportEvent, "visibility" | "qv-stats"> | "survey-settings";
  surveyLocale?: Locale;
  refresh: () => Promise<void>;
  onGap?: () => void;
  onVisibilityChange?: () => void;
  onQvStats?: () => Promise<void>;
  onComparisonItems?: () => void;
}) {
  if (!liveRefresh) return;
  let full = false;
  const reads = createLiveRead(async () => {
    const read = full ? refresh : onQvStats;
    full = false;
    await read?.();
  });
  function wakeup() {
    full = true;
    reads.wake();
  }
  const resetWithComparisons = method === "comparisons" || method === "survey";
  const survey = method === "survey" || method === "survey-settings";
  function afterReset() {
    full = false;
    reads.clearPending();
    onGap?.();
  }
  const unsubscribe = liveRefresh.subscribe({
    topic: buildRealtimeConversationTopic({ conversationSlugId }),
    conversationSlugId,
    onReconnect: wakeup,
    onGap: resetWithComparisons || onGap ? afterReset : undefined,
    onComparisonItems: resetWithComparisons
      ? () => {
          if (full) afterReset();
          onComparisonItems?.();
        }
      : onComparisonItems,
    onSourceInvalidation: (change) => {
      if (!change) onComparisonItems?.();
    },
    onSettings: wakeup,
    onAnalysis: survey
      ? (event) => {
          if (event.changeKind === "latest_state") return;
          if (
            event.changeKind !== "descriptions" ||
            (surveyLocale &&
              (event.locales.includes("en") ||
                event.locales.includes(displayLanguageCode(surveyLocale))))
          )
            wakeup();
        }
      : undefined,
    onReport: (kind, configChanged) => {
      if (kind === "visibility") {
        onVisibilityChange?.();
      } else if (kind === "qv-stats") {
        if (onQvStats) reads.wake();
      } else if (
        kind === method ||
        survey ||
        (kind === "survey" && configChanged)
      )
        wakeup();
    },
  });
  return () => {
    reads.dispose();
    unsubscribe();
  };
}
