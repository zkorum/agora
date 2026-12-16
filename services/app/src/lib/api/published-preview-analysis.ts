import { queryOptions, skipToken } from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { activitySurveyReportOptions } from "./activity-survey-report.js";
import {
  type ComparisonReport,
  comparisonReportOptions,
} from "./comparison-report.js";
import type { GatheringAnalysisResponse } from "./gathering-analysis.js";
import {
  gatheringFormatOptions,
  publicGatheringPreviewResponsesOptions,
} from "./gathering-participant-read.js";
import type { Client } from "./generated/client/index.js";
import type {
  PostApiV1ConversationParticipantQvResultsResponse,
  PostApiV1ConversationParticipantSurveyReportResponse,
} from "./generated/types.gen.js";
import {
  type MappingReport,
  mappingReportOptions,
  readMappingAnalysisView,
} from "./mapping-report.js";
import { qvResultsOptions } from "./published-qv.js";
import type {
  ResultsVisibility,
  VisibilityMethod,
} from "./results-visibility.js";

type Restriction = Exclude<ResultsVisibility, "everyone">;
interface FrameSet<R extends ComparisonReport | MappingReport> {
  current: R;
  history: { checkpointSlugId: string; report: Omit<R, "checkpoints"> }[];
}
export type PreviewSurveyResult =
  | PostApiV1ConversationParticipantSurveyReportResponse
  | { kind: "unavailable" };
function admissionLost(
  survey: PreviewSurveyResult,
): survey is
  { kind: "restricted"; reason: Restriction } | { kind: "unavailable" } {
  // no_capture/no_tally are valid survey states; an access failure is not.
  return (
    survey.kind === "restricted" ||
    (survey.kind === "unavailable" && !("reason" in survey))
  );
}
export type PublishedPreviewAnalysis =
  | { kind: "restricted"; reason: Restriction }
  | { kind: "unavailable" }
  | ({
      survey: PreviewSurveyResult;
    } & (
      | ({
          kind: "mapping";
          stagedInputMode?: MappingReport["servedInputMode"];
        } & FrameSet<MappingReport>)
      | ({ kind: "comparisons" } & FrameSet<ComparisonReport>)
      | {
          kind: "qv";
          results: Exclude<
            PostApiV1ConversationParticipantQvResultsResponse,
            { status: "restricted" }
          >;
        }
      | {
          kind: "gathering";
          responses: readonly GatheringAnalysisResponse[] | undefined;
        }
    ));

/** Prepare once in the editor, with its unsigned public client. The frame gets
 * values, never the client's session, cache, or checkpoint query callbacks. */
export function publishedPreviewAnalysisOptions({
  client,
  conversationSlugId,
  locale,
  method,
  visibility,
  preferredGroupCount,
  closed,
}: {
  client: Client | undefined;
  conversationSlugId: string;
  locale: Locale;
  method: VisibilityMethod;
  visibility: ResultsVisibility | undefined;
  preferredGroupCount?: number | null;
  closed: boolean;
}) {
  const analysisView = readMappingAnalysisView(
    preferredGroupCount === undefined
      ? null
      : String(preferredGroupCount ?? "auto"),
  );
  const scope = {
    client,
    conversationSlugId,
    locale,
    audience: "participant" as const,
  };
  return queryOptions({
    queryKey: [
      "published-preview-analysis",
      conversationSlugId,
      locale,
      method,
      visibility,
      closed,
      analysisView,
    ],
    gcTime: 0,
    staleTime: 0,
    retry: false, // Each underlying read owns its transient retry.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: !client
      ? skipToken
      : async ({
          client: cache,
          signal,
        }): Promise<PublishedPreviewAnalysis> => {
          if (
            visibility === "facilitators_only" ||
            (visibility === "while_closed" && !closed)
          )
            return { kind: "restricted", reason: visibility };
          const readSurvey = () => {
            throwIfAborted(signal);
            return cache.query(
              activitySurveyReportOptions({
                ...scope,
                mapping: method === "mapping" ? { analysisView } : undefined,
              }),
            );
          };
          if (method === "gathering") {
            const format = await cache.query(gatheringFormatOptions(scope));
            if (format.collectionRestriction)
              return {
                kind: "restricted",
                reason: format.collectionRestriction,
              };
            throwIfAborted(signal);
            const responses =
              format.responseVisibility === "everyone"
                ? (
                    await cache.query(
                      publicGatheringPreviewResponsesOptions(scope),
                    )
                  ).map(
                    ({
                      responseSlugId,
                      sourceVersion,
                      isSeed,
                      answers,
                      savedAt,
                      authorUsername,
                    }) => ({
                      responseSlugId,
                      sourceVersion,
                      isSeed,
                      answers,
                      savedAt,
                      authorUsername,
                    }),
                  )
                : undefined;
            const survey = await readSurvey();
            return admissionLost(survey)
              ? survey
              : { kind: "gathering", responses, survey };
          }
          if (method === "qv") {
            const results = await cache.query(
              qvResultsOptions({
                ...scope,
                getUserId: () => undefined,
                onSessionError: () => undefined,
              }),
            );
            if (results.status === "restricted")
              return { kind: "restricted", reason: results.reason };
            if (
              results.status === "unavailable" ||
              (!closed && results.status === "ready")
            )
              return { kind: "unavailable" };
            const survey = await readSurvey();
            return admissionLost(survey)
              ? survey
              : { kind: "qv", results, survey };
          }
          async function frames<R extends MappingReport | ComparisonReport>(
            read: (
              checkpointSlugId?: string,
            ) => Promise<
              | R
              | { kind: "restricted"; reason: Restriction }
              | { kind: "unavailable" | "missing-checkpoint" }
            >,
          ) {
            const current = await read();
            if (current.kind !== "report")
              return current.kind === "restricted"
                ? current
                : { kind: "unavailable" as const };
            const history: FrameSet<R>["history"] = [];
            for (const { checkpointSlugId } of current.checkpoints) {
              throwIfAborted(signal);
              const report = await read(checkpointSlugId);
              if (report.kind === "restricted") return report;
              if (report.kind === "unavailable")
                return { kind: "unavailable" as const };
              if (report.kind === "report") {
                // Every checkpoint read repeats the full timeline.
                const { checkpoints: _, ...frame } = report;
                history.push({ checkpointSlugId, report: frame });
              }
            }
            const survey = await readSurvey();
            return admissionLost(survey)
              ? survey
              : { kind: "frames" as const, current, history, survey };
          }
          if (method === "mapping") {
            const result = await frames<MappingReport>((checkpointSlugId) =>
              cache.query(
                mappingReportOptions({ scope, checkpointSlugId, analysisView }),
              ),
            );
            return result.kind === "frames"
              ? { ...result, kind: "mapping" }
              : result;
          }
          const result = await frames<ComparisonReport>((checkpointSlugId) =>
            cache.query(comparisonReportOptions({ scope, checkpointSlugId })),
          );
          return result.kind === "frames"
            ? { ...result, kind: "comparisons" }
            : result;
        },
  });
}
