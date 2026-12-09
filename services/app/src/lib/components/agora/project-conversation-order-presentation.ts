import * as m from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";
import type { LinkedConversationSource } from "$logic/agora/linked-conversation.js";
import { formatExactAmount } from "$logic/shared/format-amount.js";
import { conversationKinds } from "$ui/agora/conversation-kinds.js";

export interface OrderHint {
  readonly label: string;
  readonly description: string;
}

interface StagedRow {
  source: Pick<
    LinkedConversationSource,
    | "id"
    | "title"
    | "conversationType"
    | "prioritizationMethod"
    | "linkedConversation"
  >;
  index: number;
}

export interface ConversationOrderRow extends StagedRow {
  after: OrderHint | undefined;
  before: OrderHint | undefined;
}

export function projectConversationOrderRows({
  ids,
  sources,
}: {
  ids: readonly string[];
  sources: ReadonlyMap<string, StagedRow["source"]>;
}): ConversationOrderRow[] {
  const rows = new Map<string, StagedRow>();
  const followUps = new Map<string, StagedRow[]>();
  for (const [index, id] of ids.entries()) {
    const source = sources.get(id);
    if (!source) continue;
    const row = { source, index };
    rows.set(id, row);
    const parentId = source.linkedConversation?.sourceId;
    if (parentId === undefined) continue;
    const children = followUps.get(parentId);
    if (children) children.push(row);
    else followUps.set(parentId, [row]);
  }

  const list = new Intl.ListFormat(getLocale(), {
    type: "unit",
    style: "short",
  });
  function hint({
    message,
    linkedRows,
  }: {
    message: (input: { activities: string }) => string;
    linkedRows: readonly StagedRow[];
  }): OrderHint {
    const labels: string[] = [];
    const descriptions: string[] = [];
    for (const { index, source } of linkedRows) {
      // Isolate the numbered reference so the # stays before RTL digits too.
      const position = `\u2066#${formatExactAmount(index + 1)}\u2069`;
      const label = `${position} · ${conversationKinds[source.conversationType].label()}`;
      labels.push(label);
      const title =
        source.title.trim() || m.project_workspace_activity_untitled();
      descriptions.push(`${label} (\u2068${title}\u2069)`);
    }
    return {
      label: message({ activities: list.format(labels) }),
      description: message({ activities: list.format(descriptions) }),
    };
  }
  return Array.from(rows.values(), (row) => {
    const parentId = row.source.linkedConversation?.sourceId;
    const parent = parentId === undefined ? undefined : rows.get(parentId);
    const children = followUps.get(row.source.id);
    return {
      ...row,
      after:
        parent &&
        hint({ message: m.project_order_after, linkedRows: [parent] }),
      before:
        children &&
        hint({ message: m.project_order_before, linkedRows: children }),
    };
  });
}
