import * as m from "#lib/paraglide/messages.js";
import { readObservation } from "$logic/agora/observation.js";
import type {
  PolisOpinion,
  PolisOpinionGroup,
  PolisVotes,
} from "$logic/agora/polis-analysis.js";

export type Comparison = "thisGroup" | "otherGroups" | "otherParticipants";

export function voteChoices() {
  return [
    { value: "agree", label: m.authoring_agree(), color: "bg-primary-base" },
    { value: "pass", label: m.authoring_unsure(), color: "bg-sky-base" },
    {
      value: "disagree",
      label: m.authoring_disagree(),
      color: "bg-yellow-base",
    },
    {
      value: "none",
      label: m.polis_analysis_no_vote(),
      color: "bg-sky-lighter",
    },
  ] as const;
}

interface Audience {
  readonly label: string;
  readonly participants: number;
  readonly votes: PolisVotes | undefined;
}

export function summarize({ label, participants, votes }: Audience) {
  return {
    label,
    participants,
    cells:
      votes &&
      voteChoices().map((choice) => {
        const count =
          choice.value === "none"
            ? participants - votes.agree - votes.pass - votes.disagree
            : votes[choice.value];
        const share = participants ? (100 * count) / participants : 0;
        return { ...choice, count, share, percent: Math.round(share) };
      }),
  };
}

export function comparisonAudience({
  opinion,
  groups,
  selected,
  total,
  comparison,
}: {
  opinion: PolisOpinion;
  groups: readonly PolisOpinionGroup[];
  selected: PolisOpinionGroup;
  total: number;
  comparison: Exclude<Comparison, "thisGroup">;
}): Audience {
  if (comparison === "otherParticipants") {
    const v = readObservation({ series: selected.votes, id: opinion.id });
    return {
      label: m.polis_analysis_other_participants(),
      participants: total - selected.participantCount,
      votes: v && {
        agree: opinion.votes.agree - v.agree,
        disagree: opinion.votes.disagree - v.disagree,
        pass: opinion.votes.pass - v.pass,
      },
    };
  }
  const others = groups.filter((group) => group.id !== selected.id);
  const votes = { agree: 0, pass: 0, disagree: 0 };
  let complete = true;
  for (const other of others) {
    const observation = readObservation({
      series: other.votes,
      id: opinion.id,
    });
    if (!observation) {
      complete = false;
      break;
    }
    votes.agree += observation.agree;
    votes.disagree += observation.disagree;
    votes.pass += observation.pass;
  }
  return {
    label: m.polis_analysis_other_groups(),
    participants: others.reduce((n, g) => n + g.participantCount, 0),
    votes: complete ? votes : undefined,
  };
}
