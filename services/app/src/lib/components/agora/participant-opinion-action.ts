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
  | {
      kind: "edit";
      html: string;
      mode: "opinion" | "ranking_item";
      save: (content: NormalizedUserRichText) => boolean;
    }
  | { kind: "delete"; remove: () => boolean }
);

export function participantStatementActions({
  id,
  text,
  local,
  activityOpen,
  allowParticipation,
  mode,
  editSubmission,
  remove,
  open,
}: {
  id: string;
  text: string;
  local: LocalStatementSubmission | undefined;
  activityOpen: boolean;
  allowParticipation: (opener: HTMLElement, resume: () => void) => boolean;
  mode: "opinion" | "ranking_item";
  editSubmission: EditLocalStatement;
  remove: (id: string) => boolean;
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
  if (local)
    items.push({
      kind: "delete",
      open: (opener) => {
        open({ kind: "delete", opener, text, remove: () => remove(id) });
      },
    });
  return items;
}
