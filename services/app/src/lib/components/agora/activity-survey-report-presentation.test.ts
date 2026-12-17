import { expect, test } from "vitest";

import type { ActivitySurveyReport } from "#lib/api/activity-survey-report.js";

import {
  activitySurveyGroups,
  activitySurveyObservations,
  overallSurveyGroup,
} from "./activity-survey-report-presentation.js";

type Row = ActivitySurveyReport["rows"][number];
const question = {
  scope: "overall",
  clusterId: "",
  clusterLabel: "",
  questionId: "age",
  questionType: "choice",
  question: "Age",
  optionId: "under-30",
  option: "Under 30",
  isSuppressed: false,
  isPublicAggregateSuppressionEnabled: true,
} satisfies Row;

test("keeps supplied measures without inventing totals or filling missing values", () => {
  const { project, activity } = activitySurveyObservations({
    rows: [
      { ...question, surveyScope: "project", count: 0 },
      { ...question, surveyScope: "activity", percentage: 33.3 },
    ],
    group: overallSurveyGroup,
  });

  expect(project).toStrictEqual([
    {
      id: "age",
      title: "Age",
      kind: "available",
      answers: [
        { id: "under-30", label: "Under 30", count: 0, percent: undefined },
      ],
    },
  ]);
  expect(activity).toStrictEqual([
    {
      id: "age",
      title: "Age",
      kind: "available",
      answers: [
        { id: "under-30", label: "Under 30", count: undefined, percent: 33.3 },
      ],
    },
  ]);
});

test("multiple selections share one respondent total only when the capture supplies it consistently", () => {
  const travel = {
    ...question,
    question: "How do you travel?",
    questionId: "travel",
    respondentCount: 10,
  };
  const rows = [
    { ...travel, optionId: "walk", option: "Walk", count: 9 },
    { ...travel, optionId: "bus", option: "Bus", count: 7 },
  ];
  const result = () =>
    activitySurveyObservations({ rows, group: overallSurveyGroup }).activity[0];
  expect(result()).toMatchObject({ kind: "available", total: 10 });
  rows[1].respondentCount = 8;
  expect(result()).not.toHaveProperty("total");
});

test("does not display part of a suppressed question in the selected opinion group", () => {
  const cluster = {
    scope: "cluster",
    clusterId: "A",
    clusterLabel: "Group A",
  } as const;
  const rows = [
    { ...question, count: 30, percentage: 50 },
    { ...question, ...cluster, isSuppressed: true },
    {
      ...question,
      ...cluster,
      optionId: "over-30",
      option: "30 and older",
      count: 15,
    },
  ];
  const [group] = activitySurveyGroups(rows);
  expect(group.label).toBe("Group A");
  expect(
    activitySurveyObservations({ rows, group: group.value }).activity,
  ).toStrictEqual([{ id: "age", title: "Age", kind: "suppressed" }]);
  expect(
    activitySurveyObservations({ rows, group: overallSurveyGroup }).activity[0]
      ?.kind,
  ).toBe("available");
});
