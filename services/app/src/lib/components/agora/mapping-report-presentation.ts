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

type Frame = NonNullable<MappingReport["frame"]>;
type Statement = Frame["agreements"][number];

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
  checkpoint,
}: {
  frame: Frame;
  checkpoint: boolean;
}) {
  const statements = new Map<string, PolisOpinion>();
  // Keep the authorized variants separate from the presentation rows that
  // can be projected into an isolated Preview.
  const readings = new Map<
    string,
    Extract<Statement["content"], { status: "visible" }>["displayContent"]
  >();
  const groupVotes = new Map<string, Record<string, PolisVotes>>();
  function add(row: Statement) {
    if (statements.has(row.opinionSlugId)) return;
    const content = row.content;
    let display: Pick<PolisOpinion, "text" | "identity" | "edited">;
    if (content.status === "visible") {
      const { displayContent, html, moderation } = content;
      if (
        displayContent.translationControl?.canRequestAlternate &&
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
    } else if (checkpoint && content.reason === "statement_deleted") {
      display = {
        text: m.statement_deleted(),
        identity: { kind: "redacted" },
      };
    } else return;

    statements.set(row.opinionSlugId, {
      id: row.opinionSlugId,
      ...display,
      votes: {
        agree: row.numAgrees,
        disagree: row.numDisagrees,
        pass: row.numPasses,
      },
    });
    for (const stats of row.clustersStats) {
      const votes = groupVotes.get(stats.key) ?? {};
      votes[row.opinionSlugId] = {
        agree: stats.numAgrees,
        disagree: stats.numDisagrees,
        pass: stats.numPasses,
      };
      groupVotes.set(stats.key, votes);
    }
  }
  for (const list of [frame.agreements, frame.disagreements, frame.divisive]) {
    for (const row of list) add(row);
  }
  const clusters = Object.values(frame.groups).sort((a, b) =>
    a.key.localeCompare(b.key),
  );
  for (const cluster of clusters) {
    for (const row of cluster.representative) add(row);
  }
  const labels = new Map(Object.entries(frame.labels));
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
      representativeOpinionIds: cluster.representative.map(
        (row) => row.opinionSlugId,
      ),
      votes: groupVotes.get(cluster.key) ?? {},
      surveyCounts: {},
    };
  });
  return {
    statements,
    readings,
    candidate: {
      groups,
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
