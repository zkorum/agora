import type { ActivitySurveyReport } from "#lib/api/activity-survey-report.js";
import type { SurveyObservation } from "$logic/agora/survey-observations.js";

import {
  type GeographicLevel,
  geographicLevels,
} from "../../../../../shared/src/surveyGeography.js";

type Row = ActivitySurveyReport["rows"][number];
type SurveyScope = NonNullable<Row["surveyScope"]>;
type QuestionRows = [Row, ...Row[]];

export const overallSurveyGroup = "overall";

export function geographicReportLevels(rows: readonly Row[]) {
  const paths = rows.flatMap(({ geographicPath }) =>
    geographicPath?.length ? [geographicPath] : [],
  );
  if (!paths.length) return [];
  return geographicLevels.filter((level) =>
    paths.every((path) => path.some((place) => place.level === level)),
  );
}

export function geographicReportAreas({
  rows,
  level,
}: {
  rows: readonly Row[];
  level?: GeographicLevel;
}) {
  const areas = new Map<string, string>();
  const questions = new Set<string>();
  for (const { questionId, geographicPath } of rows) {
    if (!geographicPath?.length) continue;
    questions.add(questionId);
    for (const place of geographicPath) {
      if (place.level === level || place === geographicPath.at(-1)) break;
      areas.set(place.code, place.name);
    }
  }
  if (questions.size !== 1) return [];
  return [...areas]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

function geographicAnswers({
  rows,
  level,
  area,
}: {
  rows: QuestionRows;
  level: GeographicLevel | undefined;
  area?: string;
}) {
  const totals = new Map<
    string,
    { id: string; label: string; count: number }
  >();
  let total = 0;
  for (const row of rows) {
    if (!row.geographicPath || row.count === undefined) return;
    if (area && !row.geographicPath.some((place) => place.code === area))
      continue;
    const place = level
      ? row.geographicPath.find((area) => area.level === level)
      : row.geographicPath.at(-1);
    if (!place && row.geographicPath.length) return;
    if (!row.count) continue;
    const id = place?.code ?? "";
    total += row.count;
    totals.set(id, {
      id: id || row.optionId,
      label: place?.name ?? row.option,
      count: (totals.get(id)?.count ?? 0) + row.count,
    });
  }
  const answers = [...totals.values()].map((item) => ({
    ...item,
    percent: (100 * item.count) / total,
  }));
  return { answers, total };
}

function groupValue(row: Row) {
  return row.scope === "overall"
    ? overallSurveyGroup
    : `cluster:${row.clusterId}`;
}

export function activitySurveyGroups(rows: readonly Row[]) {
  const groups = new Map<string, string>();
  for (const row of rows) {
    if (row.scope === "cluster") groups.set(groupValue(row), row.clusterLabel);
  }
  return [...groups].map(([value, label]) => ({ value, label }));
}

function observations({
  questions,
  level,
  area,
}: {
  questions: Map<string, QuestionRows>;
  level?: GeographicLevel;
  area?: string;
}): SurveyObservation[] {
  return [...questions].map(([id, rows]): SurveyObservation => {
    const title = rows[0].question;
    if (rows.some(({ isSuppressed }) => isSuppressed))
      return { id, title, kind: "suppressed" };
    if (
      rows.every(
        ({ count, percentage }) =>
          count === undefined && percentage === undefined,
      )
    )
      return { id, title, kind: "unavailable" };
    const geography = geographicAnswers({ rows, level, area });
    if (geography) return { id, title, kind: "available", ...geography };
    const total = rows[0].respondentCount;
    return {
      id,
      title,
      kind: "available",
      ...(total !== undefined &&
      rows.every((row) => row.respondentCount === total)
        ? { total }
        : {}),
      answers: rows.map(({ optionId, option, count, percentage }) => ({
        id: optionId,
        label: option,
        count,
        percent: percentage,
      })),
    };
  });
}

export function activitySurveyObservations({
  rows,
  group,
  level,
  area,
}: {
  rows: readonly Row[];
  group: string;
  level?: GeographicLevel;
  area?: string;
}): Record<SurveyScope, SurveyObservation[]> {
  const questions = {
    project: new Map<string, QuestionRows>(),
    activity: new Map<string, QuestionRows>(),
  };
  for (const row of rows) {
    if (groupValue(row) !== group) continue;
    const scoped = questions[row.surveyScope ?? "activity"];
    const options = scoped.get(row.questionId);
    if (options) options.push(row);
    else scoped.set(row.questionId, [row]);
  }
  return {
    project: observations({ questions: questions.project, level, area }),
    activity: observations({ questions: questions.activity, level, area }),
  };
}
