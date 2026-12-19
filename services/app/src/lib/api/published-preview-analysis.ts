import { QueryClient } from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { activitySurveyReportOptions } from "./activity-survey-report.js";
import { hasHttpStatus } from "./api-request-error.js";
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
      | {
          kind: "mapping";
          current: MappingReport;
          stagedInputMode?: MappingReport["servedInputMode"];
        }
      | { kind: "comparisons"; current: ComparisonReport }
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

export type PublishedPreviewCheckpoint =
  | { kind: "checkpoint"; mapping: MappingReport }
  | { kind: "checkpoint"; comparison: ComparisonReport }
  | { kind: "checkpoint"; missing: true };

export function previewRestriction({
  visibility,
  closed,
}: {
  visibility: ResultsVisibility | undefined;
  closed: boolean;
}) {
  return visibility === "facilitators_only" ||
    (visibility === "while_closed" && !closed)
    ? visibility
    : undefined;
}

/** Only the editor holds the unsigned client and the checkpoint slugs. Keep
 * these reads local to the connected document so teardown cancels them
 * without cancelling reads in a participant page or a subsequent Preview. */
export function createPublishedPreviewAnalysis({
  client,
  signal,
  conversationSlugId,
  locale,
  method,
  visibility,
  preferredGroupCount,
  closed,
}: {
  client: Client;
  signal: AbortSignal;
  conversationSlugId: string;
  locale: Locale;
  method: VisibilityMethod;
  visibility: ResultsVisibility | undefined;
  preferredGroupCount?: number | null;
  closed: boolean;
}) {
  throwIfAborted(signal);
  // Each historical response repeats the full timeline. Only retain the
  // projected frame in Preview once the request has settled.
  const cache = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } });
  cache.mount();
  const checkpoints = new Map<string, string>();
  signal.addEventListener(
    "abort",
    () => {
      checkpoints.clear();
      cache.clear();
      cache.unmount();
    },
    { once: true },
  );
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
  const readSurvey = () => {
    throwIfAborted(signal);
    return cache.query(
      activitySurveyReportOptions({
        ...scope,
        mapping: method === "mapping" ? { analysisView } : undefined,
      }),
    );
  };

  async function read(
    checkpointSlugId?: string,
  ): Promise<PublishedPreviewAnalysis | PublishedPreviewCheckpoint> {
    const reason = previewRestriction({ visibility, closed });
    if (reason) return { kind: "restricted", reason };
    if (method === "gathering") {
      const format = await cache.query(gatheringFormatOptions(scope));
      if (format.collectionRestriction)
        return { kind: "restricted", reason: format.collectionRestriction };
      throwIfAborted(signal);
      const responses =
        format.responseVisibility === "everyone"
          ? (
              await cache.query(publicGatheringPreviewResponsesOptions(scope))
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
      const results = await cache.query(qvResultsOptions(scope));
      if (results.status === "restricted")
        return { kind: "restricted", reason: results.reason };
      if (
        results.status === "unavailable" ||
        (!closed && results.status === "ready")
      )
        return { kind: "unavailable" };
      const survey = await readSurvey();
      return admissionLost(survey) ? survey : { kind: "qv", results, survey };
    }
    const report =
      method === "mapping"
        ? await cache.query(
            mappingReportOptions({ scope, checkpointSlugId, analysisView }),
          )
        : await cache.query(
            comparisonReportOptions({ scope, checkpointSlugId }),
          );
    if (report.kind === "missing-checkpoint")
      return { kind: "checkpoint", missing: true };
    if (report.kind !== "report") return report;
    if (checkpointSlugId !== undefined)
      return "analysisView" in report
        ? { kind: "checkpoint", mapping: report }
        : { kind: "checkpoint", comparison: report };
    const survey = await readSurvey();
    if (admissionLost(survey)) return survey;
    return "analysisView" in report
      ? { kind: "mapping", current: report, survey }
      : { kind: "comparisons", current: report, survey };
  }

  return async (
    checkpointId?: string,
  ): Promise<PublishedPreviewAnalysis | PublishedPreviewCheckpoint> => {
    throwIfAborted(signal);
    const slug =
      checkpointId === undefined ? undefined : checkpoints.get(checkpointId);
    if (checkpointId !== undefined && slug === undefined)
      return { kind: "checkpoint", missing: true };
    let result;
    try {
      result = await read(slug);
    } catch (error) {
      if (!hasHttpStatus(error, [401, 403, 404])) throw error;
      result = { kind: "unavailable" } as const;
    }
    throwIfAborted(signal);
    if (result.kind !== "checkpoint") {
      checkpoints.clear();
      if (result.kind === "mapping" || result.kind === "comparisons")
        result.current.checkpoints.forEach(({ checkpointSlugId }, index) =>
          checkpoints.set(String(index), checkpointSlugId),
        );
    }
    return result;
  };
}
