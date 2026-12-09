import type { OpinionReportTarget } from "#lib/api/opinion-report.js";
import type { ParticipantOpinionMenuItem } from "$ui/agora/view-types.js";

import type { NormalizedUserRichText } from "../../../../../shared/src/richText.js";
import type { LocalStatementSubmission } from "./view-types.js";

export type EditLocalStatement = (edit: {
  id: string;
  html: string;
  content: NormalizedUserRichText;
}) => boolean;

export type ParticipantOpinionAction = {
  text: string;
  opener: HTMLElement;
} & (
  | { kind: "report"; target: OpinionReportTarget; onreported: () => void }
  | {
      kind: "edit";
      html: string;
      mode: "opinion" | "ranking_item";
      save: (content: NormalizedUserRichText) => boolean;
    }
  | { kind: "delete"; remove: () => boolean }
);

/** Only local submissions have an editable rich-text document. A published
 * example can be owned (and removable) without being editable. */
export function participantStatementActions({
  id,
  text,
  local,
  ownsPublished,
  activityOpen,
  allowParticipation,
  mode,
  editSubmission,
  remove,
  report,
  onreported,
  open,
}: {
  id: string;
  text: string;
  local: LocalStatementSubmission | undefined;
  ownsPublished: boolean;
  activityOpen: boolean;
  allowParticipation: (opener: HTMLElement, resume: () => void) => boolean;
  mode: "opinion" | "ranking_item";
  editSubmission: EditLocalStatement;
  remove: (id: string) => boolean;
  report: OpinionReportTarget | undefined;
  onreported: () => void;
  open: (action: ParticipantOpinionAction) => void;
}): ParticipantOpinionMenuItem[] {
  const items: ParticipantOpinionMenuItem[] = [];
  if (local && activityOpen)
    items.push({
      kind: "edit",
      open: (opener) => {
        const begin = () => {
          open({
            kind: "edit",
            mode,
            opener,
            text,
            html: local.html,
            save: (content) =>
              editSubmission({ id, html: local.html, content }),
          });
        };
        if (allowParticipation(opener, begin)) begin();
      },
    });
  if (local || ownsPublished)
    items.push({
      kind: "delete",
      open: (opener) => {
        open({ kind: "delete", opener, text, remove: () => remove(id) });
      },
    });
  else if (report)
    items.push({
      kind: "report",
      open: (opener) => {
        open({ kind: "report", opener, text, target: report, onreported });
      },
    });
  return items;
}
