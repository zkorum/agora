import type { ActivitySurveyReport } from "#lib/api/activity-survey-report.js";
import type { SurveyObservation } from "$logic/agora/survey-observations.js";

type Row = ActivitySurveyReport["rows"][number];
type SurveyScope = NonNullable<Row["surveyScope"]>;
type QuestionRows = [Row, ...Row[]];

export const overallSurveyGroup = "overall";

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

function observations(
  questions: Map<string, QuestionRows>,
): SurveyObservation[] {
  return [...questions].map(([id, rows]): SurveyObservation => {
    const title = rows[0].question;
    // Never expose a partial distribution for a suppressed question/group.
    if (rows.some(({ isSuppressed }) => isSuppressed))
      return { id, title, kind: "suppressed" };
    if (
      rows.every(
        ({ count, percentage }) =>
          count === undefined && percentage === undefined,
      )
    )
      return { id, title, kind: "unavailable" };
    // A multiple-choice respondent can contribute to several option counts.
    // Older captures need not have stored a denominator.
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
}: {
  rows: readonly Row[];
  group: string;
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
    project: observations(questions.project),
    activity: observations(questions.activity),
  };
}
