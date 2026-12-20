import type { ContributionDisplay } from "#lib/api/contribution-translation.js";
import type { MappingReport } from "#lib/api/mapping-report.js";
import * as m from "#lib/paraglide/messages.js";
import type {
  PolisOpinion,
  PolisOpinionGroup,
  PolisVotes,
} from "$logic/agora/polis-analysis.js";
import { getProjectBodyExcerpt } from "$logic/agora/project-rich-text.js";
import type { StatementIdentity } from "$logic/agora/statement-identity.js";
import { formatExactAmount } from "$logic/shared/format-amount.js";

type Statement = NonNullable<MappingReport["opinions"]>[number];

export function mappingReportSections({
  participant,
  hasGroups,
  hasSurvey,
  showResults,
}: {
  participant: boolean;
  hasGroups: boolean;
  hasSurvey: boolean;
  showResults: boolean;
}) {
  const sections = [
    { value: "summary", label: m.polis_analysis_summary() },
    { value: "me", label: m.polis_analysis_me() },
    { value: "groups", label: m.polis_analysis_groups() },
    { value: "approved", label: m.polis_analysis_approved() },
    { value: "rejected", label: m.polis_analysis_rejected() },
    { value: "divisive", label: m.polis_analysis_divisive() },
    { value: "statements", label: m.prioritization_analysis_statements() },
    { value: "survey", label: m.polis_analysis_survey() },
  ] as const;
  return sections.filter(({ value }) => {
    if (value === "summary") return true;
    if (value === "survey") return hasSurvey;
    if (!showResults) return false;
    if (value === "statements") return true;
    return hasGroups && (value !== "me" || participant);
  });
}

export type MappingReportSection = ReturnType<
  typeof mappingReportSections
>[number]["value"];

const emptyOutcome = {
  qualifiedOpinionIds: [],
  lowerRankedOpinionIds: [],
} as const;

function visibleStatementIdentity({
  row,
  checkpoint,
}: {
  row: Statement;
  checkpoint: boolean;
}): StatementIdentity {
  if (row.isSeed) return { kind: "seed" };
  // The checkpoint API can retain a statement while withholding its author.
  if (checkpoint && row.username === undefined)
    return { kind: "deleted-account" };
  if (row.createdAt) {
    return {
      kind: "submitted",
      participant: row.username
        ? { username: row.username }
        : { label: "anonymous" },
      createdAt: Date.parse(row.createdAt),
    };
  }
  return {
    kind: "configured",
    credit: row.username ? { username: row.username } : undefined,
  };
}

export function mappingFramePresentation({
  frame,
  opinions,
  servedInputMode,
  liveOpinions,
  checkpoint,
  selectedText,
}: Pick<MappingReport, "frame" | "opinions" | "servedInputMode"> & {
  liveOpinions?: MappingReport["opinions"];
  checkpoint: boolean;
  selectedText?: (display: ContributionDisplay) => string | undefined;
}) {
  const statements = new Map<string, PolisOpinion>();
  // Keep the authorized variants separate from the presentation rows that
  // can be projected into an isolated Preview.
  const readings = new Map<
    string,
    Extract<Statement["content"], { status: "visible" }>["displayContent"]
  >();
  const groupVotes = new Map<string, Record<string, PolisVotes>>();
  // Pause holds the vote snapshot, not the language preference or permission
  // to translate the same revision.
  const live =
    liveOpinions &&
    new Map(
      liveOpinions.map(({ opinionSlugId, content }) => [
        opinionSlugId,
        content,
      ]),
    );
  for (const row of opinions ?? []) {
    const content = row.content;
    let display: Pick<PolisOpinion, "text" | "identity" | "edited">;
    if (content.status === "visible") {
      const { html, moderation } = content;
      const latest = live?.get(row.opinionSlugId);
      if (latest?.status === "redacted") continue;
      const displayContent =
        latest?.displayContent.sourceVersion ===
        content.displayContent.sourceVersion
          ? latest.displayContent
          : content.displayContent;
      // Retained results can include a former participant's text even
      // though the current statement can no longer be opened or reported.
      const retainedOnly =
        (checkpoint || servedInputMode === "closing") &&
        !row.isSeed &&
        row.createdAt === undefined &&
        row.username === undefined;
      if (
        !retainedOnly &&
        !(moderation.status === "moderated" && moderation.action === "hide")
      )
        readings.set(row.opinionSlugId, displayContent);
      display = {
        text: getProjectBodyExcerpt(
          displayContent.status === "available"
            ? displayContent.content.content
            : html,
        ),
        edited: row.isEdited,
        identity: visibleStatementIdentity({ row, checkpoint }),
      };
    } else if (
      checkpoint ||
      (servedInputMode === "closing" && content.reason === "statement_deleted")
    ) {
      display = {
        text:
          content.reason === "hidden_by_moderation"
            ? m.statement_moderated()
            : m.statement_deleted(),
        identity: { kind: "redacted" },
      };
    } else continue;

    const votes = row.votes;
    statements.set(row.opinionSlugId, {
      id: row.opinionSlugId,
      identity: display.identity,
      edited: display.edited,
      // Keep the card, accessible name and search index in sync with the
      // dialog without rebuilding the whole frame on a language toggle.
      get text() {
        const reading = readings.get(row.opinionSlugId);
        const alternate =
          reading?.status === "available" &&
          reading.translationControl?.canRequestAlternate &&
          selectedText
            ? selectedText(reading)
            : undefined;
        return alternate === undefined
          ? display.text
          : getProjectBodyExcerpt(alternate);
      },
      votes: {
        agree: votes?.numAgrees ?? 0,
        disagree: votes?.numDisagrees ?? 0,
        pass: votes?.numPasses ?? 0,
      },
    });
    for (const stats of row.groupVotes ?? []) {
      const votes = groupVotes.get(stats.key) ?? {};
      votes[row.opinionSlugId] = {
        agree: stats.numAgrees,
        disagree: stats.numDisagrees,
        pass: stats.numPasses,
      };
      groupVotes.set(stats.key, votes);
    }
  }
  const clusters = Object.values(frame?.groups ?? {}).sort((a, b) =>
    a.key.localeCompare(b.key),
  );
  const labels = new Map(Object.entries(frame?.labels ?? {}));
  const groups = clusters.map((cluster, index): PolisOpinionGroup => {
    const label = labels.get(cluster.key);
    const name = label?.aiLabel.trim();
    return {
      id: cluster.key,
      name: name?.length
        ? name
        : m.mapping_report_group_name({ count: formatExactAmount(index + 1) }),
      description: label?.aiSummary ?? "",
      participantCount: cluster.numUsers,
      representativeOpinionIds: cluster.representativeOpinionIds,
      votes: groupVotes.get(cluster.key) ?? {},
      surveyCounts: {},
    };
  });
  return {
    statements,
    readings,
    candidate: {
      groups,
      outcomes: frame?.outcomes ?? {
        approved: emptyOutcome,
        rejected: emptyOutcome,
        divisive: emptyOutcome,
      },
      myGroupId: clusters.find((cluster) => cluster.isUserInCluster)?.key,
    },
  };
}

export function mappingCheckpointLabel(
  checkpoint: MappingReport["checkpoints"][number],
) {
  if (checkpoint.reasons.some(({ reason }) => reason === "conversation_closed"))
    return m.conversation_status_closed();
  if (
    checkpoint.reasons.some(
      ({ reason }) => reason === "first_displayable_analysis",
    )
  )
    return m.polis_controls_start();
  const reason = checkpoint.reasons.at(0);
  if (reason?.reason === "major_participation_milestone")
    return m.comparison_checkpoint_participants({
      count: formatExactAmount(
        reason.participantCount ?? checkpoint.participantCount,
      ),
    });
  if (reason?.reason === "major_vote_milestone")
    return m.mapping_report_vote_milestone({
      count: formatExactAmount(reason.voteCount ?? checkpoint.voteCount),
    });
  if (reason?.groupCount)
    return m.polis_controls_groups({
      count: formatExactAmount(reason.groupCount),
    });
  return m.draft_preview_analysis();
}
