import { expect, it } from "vitest";

import {
  facilitatorLinkedNext,
  type LinkedConversationSource,
  orderedLinkedConversations,
} from "./linked-conversation.js";

function source({
  id,
  conversationType,
  status = "draft",
  from,
}: Pick<LinkedConversationSource, "id" | "conversationType"> & {
  status?: LinkedConversationSource["status"];
  from?: string;
}): LinkedConversationSource {
  return {
    id,
    title: id,
    conversationType,
    status,
    contributions: [],
    linkedConversation: from
      ? {
          sourceId: from,
          selection: "specific",
          selectedIds: [],
          reviews: [],
          closeSourceOnPublish: false,
        }
      : undefined,
  };
}

it("uses the complete saved order for project hints, never a partial page or catalog order", () => {
  const first = {
    ...source({ id: "draft:first", conversationType: "gathering" }),
    slugId: "first",
  };
  const last = {
    ...source({ id: "draft:last", conversationType: "polis" }),
    slugId: "last",
  };
  const published = {
    ...source({
      id: "published",
      conversationType: "polis",
      status: "closed",
    }),
    slugId: "published",
  };
  const sources = [published, last, first];
  const order = orderedLinkedConversations({
    sources,
    conversations: [
      { status: "draft", draftSlugId: "first" },
      { status: "closed", conversationSlugId: "published" },
      { status: "draft", draftSlugId: "last" },
    ],
  });
  expect(order).toEqual([first, published, last]);
  expect(
    orderedLinkedConversations({
      sources,
      conversations: [{ status: "draft", draftSlugId: "first" }],
    }),
  ).toBeUndefined();
  const project = { sources: order ?? [], context: "project" } as const;
  for (const anchorId of [last.id, published.id]) {
    expect(facilitatorLinkedNext({ ...project, anchorId }).suggestions).toEqual(
      [{ sourceId: anchorId, targetType: "prioritizing" }],
    );
  }
  expect(
    facilitatorLinkedNext({ ...project, anchorId: first.id }).suggestions,
  ).toEqual([]);
  expect(
    facilitatorLinkedNext({
      ...project,
      anchorId: first.id,
      context: "activity",
    }).suggestions,
  ).toEqual([
    { sourceId: first.id, targetType: "prioritizing" },
    { sourceId: first.id, targetType: "polis" },
  ]);
});

it("one matching draft replaces both hints; deliberate branches remain separate in saved order", () => {
  const gathering = source({
    id: "g",
    conversationType: "gathering",
    status: "open",
  });
  const mapping = source({ id: "m", conversationType: "polis", from: "g" });
  const ranking = source({
    id: "p",
    conversationType: "prioritizing",
    from: "g",
    status: "closed",
  });
  const other = source({
    id: "other",
    conversationType: "polis",
    from: "elsewhere",
  });
  const input = { context: "activity", anchorId: "g" } as const;
  expect(
    facilitatorLinkedNext({ ...input, sources: [gathering, mapping, other] }),
  ).toEqual({
    suggestions: [],
    followUps: [mapping],
  });
  expect(
    facilitatorLinkedNext({
      ...input,
      sources: [gathering, ranking, other, mapping],
    }),
  ).toEqual({
    suggestions: [],
    followUps: [ranking, mapping],
  });
});

it("matches amendments on the direct Gathering, not the original collection or a sibling", () => {
  const original = source({
    id: "g",
    conversationType: "gathering",
    status: "closed",
  });
  const amendment = source({
    id: "a",
    conversationType: "gathering",
    from: "g",
  });
  const mapping = source({ id: "m", conversationType: "polis", from: "a" });
  const sibling = source({
    id: "p",
    conversationType: "prioritizing",
    from: "a",
  });
  const next = source({ id: "next", conversationType: "gathering", from: "a" });
  const sources = [original, amendment, mapping, sibling];
  const input = { context: "activity", anchorId: "m" } as const;
  expect(facilitatorLinkedNext({ ...input, sources }).suggestions).toEqual([
    { sourceId: "m", targetType: "prioritizing" },
    { sourceId: "a", targetType: "gathering" },
  ]);
  for (const anchorId of ["m", "p"]) {
    expect(
      facilitatorLinkedNext({
        ...input,
        anchorId,
        sources: [...sources, next],
      }),
    ).toEqual({
      suggestions: [],
      followUps: [next],
    });
  }
});
