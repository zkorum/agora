import { expect, test } from "vitest";

import {
  initialConversationSettings,
  linkedParticipationSettings,
} from "$logic/agora/conversation-settings.js";
import {
  eligibleLinkedSources,
  generatePendingMappingStatements,
  isLinkedSourceReady,
  linkedContributionReviews,
  type LinkedConversation,
  linkedConversationSchema,
  type LinkedConversationSource,
  type LinkedConversationType,
  mappingGenerationStatus,
  pendingMappingResponseIds,
  selectedLinkedContributions,
  selectLinkedConversation,
  updateMappingStatementReview,
} from "$logic/agora/linked-conversation.js";

import { composeSetup } from "./compose-setup.js";
import {
  conversationSetupSchema,
  createdProjectConversationSchema,
  linkedConversationSetupSchema,
} from "./conversation-setup.js";
import { draftAuthoringInputs } from "./draft-authoring.js";
import { projectLinkedConversationSources } from "./linked-conversation-sources.js";
import { prepareLinkedPublication } from "./mock/linked-publication.js";
import type { ProjectConversationDraft } from "./projects.js";

const format = [
  {
    fieldId: crypto.randomUUID(),
    label: "Idea",
    required: true,
    characterLimit: 240,
  },
];
const empty = { statements: [], responses: [], format: [] };
const projectSlug = "planning";
const createdAt = "2026-11-17T12:00:00.000Z";
function draft({
  kind = "gathering",
  title = "Planning",
  link,
}: {
  kind?: LinkedConversationType;
  title?: string;
  link?: LinkedConversation;
} = {}): ProjectConversationDraft {
  return {
    id: crypto.randomUUID(),
    createdAt,
    projectSlug,
    conversationType: kind,
    editorSettings: {
      ...initialConversationSettings({ kind, title }),
      linkedConversation: link,
    },
    authoringContent: { ...empty, format },
  };
}
function link(sourceId: string): LinkedConversation {
  return {
    sourceId,
    selection: "all",
    selectedIds: [],
    reviews: [],
    closeSourceOnPublish: true,
  };
}
function project(drafts: ProjectConversationDraft[]) {
  return projectLinkedConversationSources({
    projects: [],
    drafts,
    conversations: [],
    projectSlug,
    untitled: "Untitled",
  });
}

test.each(["gathering", "polis", "qv", "pairwise", "bws"] as const)(
  "a ready draft can supply zero contributions to %s",
  (method) => {
    const root = draft();
    root.authoringContent = {
      ...empty,
      format,
      responses: [
        {
          id: crypto.randomUUID(),
          answers: [{ fieldId: format[0].fieldId, value: "Not published" }],
        },
      ],
    };
    const [source] = project([root]);
    expect(isLinkedSourceReady(source)).toBe(true);
    const kind =
      method === "gathering" || method === "polis" ? method : "prioritizing";
    const settings = initialConversationSettings({ kind, title: "Next" });
    settings.linkedConversation = selectLinkedConversation({
      source,
      targetType: kind,
    });
    settings.participation = linkedParticipationSettings({
      source,
      participation: settings.participation,
    });
    if (method === "qv" || method === "bws" || method === "pairwise") {
      if (settings.participation.kind !== "prioritizing")
        throw new Error("Missing method");
      settings.participation.method = method;
    }
    const setup = linkedConversationSetupSchema.parse(
      composeSetup({ settings, content: empty, linkedSource: source }),
    );
    const publication = prepareLinkedPublication({
      source,
      link: settings.linkedConversation,
      setup,
      participants: [],
      newId: () => crypto.randomUUID(),
    });
    expect(publication).toMatchObject({
      linkedConversation: {
        sourceId: root.id,
        selection: "specific",
        selectedIds: [],
        closeSourceOnPublish: false,
      },
      linkedSourceAtPublish: {
        id: root.id,
        status: "draft",
        contributions: [],
      },
    });
    // Both the draft status snapshot and the empty linked QV setup survive storage validation.
    const record = { projectSlug, id: crypto.randomUUID(), createdAt, setup };
    expect(
      createdProjectConversationSchema.parse({ ...record, ...publication })
        .seedIds,
    ).toEqual([]);
    if (method === "qv") {
      expect(conversationSetupSchema.safeParse(setup).success).toBe(false);
      expect(createdProjectConversationSchema.safeParse(record).success).toBe(
        false,
      );
    }
  },
);

test.each(["all", "specific"] as const)(
  "prioritization publishes and credits only current included statements (%s)",
  (selection) => {
    const source = {
      id: crypto.randomUUID(),
      title: "Ideas",
      conversationType: "polis",
      status: "open",
      contributions: [
        { id: "park", content: "Plant trees" },
        { id: "path", content: "Improve paths" },
        { id: "bus", content: "Add a bus" },
        { id: "library", content: "Extend library hours" },
      ],
    } satisfies LinkedConversationSource;
    const linked = selectLinkedConversation({
      source,
      targetType: "prioritizing",
      selection,
      selectedIds:
        selection === "specific" ? ["park", "path", "bus", "library"] : [],
    });
    linked.reviews.push(
      { id: "path", content: "Repair the school path", accepted: true },
      { id: "bus", content: "Add a bus", accepted: false },
    );
    const publication = prepareLinkedPublication({
      source: {
        ...source,
        contributions: [
          { id: "park", content: "Plant shade trees" },
          { id: "path", content: "Improve all paths" },
          { id: "bus", content: "Add a bus" },
          { id: "seats", content: "Install benches" },
        ],
      },
      link: linked,
      setup: {
        conversationType: "prioritizing",
        prioritizationType: "qv",
        title: "Priorities",
        description: "",
        allowOpposition: true,
        seedStatements: [{ content: "Manual statement" }],
      },
      participants: [],
      newId: () => crypto.randomUUID(),
    });
    const includesNew = selection === "all";
    expect(publication).toMatchObject({
      setup: {
        seedStatements: [
          { content: "Plant shade trees" },
          { content: "Repair the school path" },
          ...(includesNew ? [{ content: "Install benches" }] : []),
          { content: "Manual statement" },
        ],
      },
      linkedConversation: {
        selection: "specific",
        selectedIds: includesNew ? ["park", "path", "seats"] : ["park", "path"],
        reviews: [
          { id: "path", content: "Repair the school path", accepted: true },
        ],
      },
      linkedSourceAtPublish: {
        contributions: [
          { id: "park", content: "Plant shade trees" },
          { id: "path", content: "Improve all paths" },
          ...(includesNew ? [{ id: "seats", content: "Install benches" }] : []),
        ],
      },
    });
  },
);

test("a committed selection prepares a draft batch; an unchanged save or reload does not restart it", () => {
  const source: LinkedConversationSource = {
    id: crypto.randomUUID(),
    title: "Access to the square",
    conversationType: "gathering",
    status: "open",
    contributions: [
      {
        id: "bus",
        content: "",
        answers: [
          { fieldId: crypto.randomUUID(), value: "Transport" },
          {
            fieldId: crypto.randomUUID(),
            value:
              "The evening bus should stop at the square. I work late on Thursdays.",
          },
        ],
      },
    ],
  };
  const link = selectLinkedConversation({
    source,
    targetType: "polis",
    selection: "specific",
    selectedIds: ["bus"],
  });
  const saved = linkedConversationSchema.parse(link);
  const batch = saved.mappingGeneration;
  if (!batch) throw new Error("Missing prepared batch");
  expect(
    mappingGenerationStatus({ source, link: saved, now: batch.readyAt - 1 }),
  ).toBe("preparing");
  const settings = initialConversationSettings({
    kind: "polis",
    title: "Transport",
  });
  settings.linkedConversation = saved;
  expect(
    composeSetup({ settings, content: empty, linkedSource: source }),
  ).toBeUndefined();
  const unchanged = selectLinkedConversation({
    source,
    targetType: "polis",
    selection: "specific",
    selectedIds: ["bus"],
    previous: saved,
    now: batch.readyAt + 100,
  });
  expect(unchanged.mappingGeneration).toEqual(batch);
  expect(
    mappingGenerationStatus({ source, link: unchanged, now: batch.readyAt }),
  ).toBe("ready");
  expect(unchanged.reviews).toEqual([
    {
      id: "bus",
      accepted: true,
      content: "The evening bus should stop at the square.",
    },
  ]);
  expect(JSON.stringify(unchanged)).not.toContain("Thursdays");
  const emptySelection = selectLinkedConversation({
    source,
    targetType: "polis",
    selection: "specific",
    selectedIds: [],
    previous: saved,
  });
  expect(
    mappingGenerationStatus({ source, link: emptySelection, now: Date.now() }),
  ).toBe("ready");
  expect(emptySelection.reviews).toEqual([]);
});

test.each([{ accepted: true }, { accepted: false, dismissed: false }] as const)(
  "regenerating a selected response preserves its facilitator edit, including older pending edits ($accepted)",
  (decision) => {
    const missing: LinkedConversationSource = {
      id: "g",
      title: "Ideas",
      conversationType: "gathering",
      status: "open",
      contributions: [],
    };
    const previous: LinkedConversation = {
      ...link(missing.id),
      selection: "specific",
      mappingInputMode: "current",
      selectedIds: ["r"],
      reviews: [
        {
          id: "r",
          ...decision,
          originalContent: "Private source excerpt",
          content: "Keep the footpath accessible.",
        },
      ],
    };
    const selected = selectLinkedConversation({
      source: missing,
      targetType: "polis",
      selection: "specific",
      selectedIds: ["r"],
      previous,
      now: 0,
    });
    expect(selected.reviews).toEqual([
      {
        id: "r",
        accepted: true,
        content: "Keep the footpath accessible.",
      },
    ]);
    const available = {
      ...missing,
      contributions: [{ id: "r", content: "Widen the footpath." }],
    };
    expect(
      mappingGenerationStatus({ source: available, link: selected, now: 1 }),
    ).toBe("unprepared");
    const restored = selectLinkedConversation({
      source: available,
      targetType: "polis",
      selection: "specific",
      selectedIds: ["r"],
      previous: selected,
      now: 1,
    });
    expect(restored.reviews).toEqual([
      {
        id: "r",
        accepted: true,
        content: "Keep the footpath accessible.",
        originalContent: "Widen the footpath.",
      },
    ]);
  },
);

test("Mapping publishes accepted wording and activity credit without retaining Gathering inputs or review notes", () => {
  const source: LinkedConversationSource = {
    id: crypto.randomUUID(),
    title: "Gathering",
    conversationType: "gathering",
    status: "open",
    contributions: [
      { id: "trees", content: "Plant trees" },
      { id: "bus", content: "Add a bus" },
    ],
  };
  const settings = initialConversationSettings({ kind: "polis", title: "Map" });
  const link = selectLinkedConversation({
    source,
    targetType: "polis",
    selection: "specific",
    selectedIds: ["trees", "bus"],
    now: 0,
  });
  settings.linkedConversation = link;
  const content = {
    ...empty,
    statements: [{ id: "manual", content: "Build a library" }],
  };
  expect(
    composeSetup({ settings, content, linkedSource: source }),
  ).toMatchObject({
    seedOpinions: ["Plant trees", "Add a bus", "Build a library"],
  });
  // Reloading the previous Add/Dismiss UI's batch includes the pending
  // statement but must not restore one the facilitator dismissed.
  settings.linkedConversation = linkedConversationSchema.parse({
    ...link,
    reviews: [
      {
        id: "trees",
        content: "Plant trees",
        accepted: false,
        dismissed: false,
      },
      { id: "bus", accepted: false, dismissed: true },
    ],
  });
  expect(
    composeSetup({ settings, content, linkedSource: source }),
  ).toMatchObject({ seedOpinions: ["Plant trees", "Build a library"] });

  link.reviews = link.reviews.map((row) =>
    row.id === "trees"
      ? {
          id: row.id,
          originalContent: row.originalContent,
          accepted: true,
          content: "Plant shade trees",
        }
      : { ...row, accepted: false },
  );
  const changedSource = {
    ...source,
    contributions: [
      { id: "trees", content: "Plant fruit trees" },
      { id: "bus", content: "Add an electric bus" },
    ],
  };
  const publication = prepareLinkedPublication({
    source: changedSource,
    link: linkedConversationSchema.parse(link),
    setup: {
      conversationType: "polis",
      title: "Map",
      description: "",
      display: "feed",
      allowNewOpinions: true,
      seedOpinions: ["Build a library"],
    },
    participants: [],
    newId: () => crypto.randomUUID(),
  });
  expect(publication?.setup).toMatchObject({
    seedOpinions: ["Plant shade trees", "Build a library"],
  });
  expect(publication?.linkedConversation).toEqual({
    sourceId: source.id,
    selection: "specific",
    closeSourceOnPublish: true,
    selectedIds: [],
    reviews: [],
  });
  expect(publication?.linkedSourceAtPublish).toMatchObject({
    id: source.id,
    title: source.title,
    contributions: [],
  });
});

test("legacy Mapping removals stay excluded until selected again; wording edits survive Apply", () => {
  const contributions = [
    { id: "park", content: "Current source wording" },
    { id: "path", content: "A new footpath" },
  ];
  const source = {
    id: "gathering",
    title: "Gathering",
    status: "open",
    conversationType: "gathering",
    contributions,
  } satisfies LinkedConversationSource;
  const legacy: LinkedConversation = {
    ...link(source.id),
    reviews: [
      { id: "park", accepted: true, content: "Saved facilitator edit" },
      { id: "path", accepted: false, content: "Discarded private wording" },
    ],
  };
  const settings = initialConversationSettings({
    kind: "polis",
    title: "Mapping",
  });
  settings.linkedConversation = legacy;
  expect(
    composeSetup({
      settings,
      content: empty,
      linkedSource: { ...source, contributions: [contributions[0]] },
    }),
  ).toBeUndefined();
  const previous = selectLinkedConversation({
    source,
    targetType: "polis",
    selection: "specific",
    selectedIds: ["path", "park"],
    previous: legacy,
  });
  const rows = linkedContributionReviews({
    selected: contributions,
    targetType: "polis",
    previous,
  });
  expect(rows[0]).toMatchObject({
    content: "Saved facilitator edit",
    originalContent: "Current source wording",
    latestContent: "Current source wording",
  });
  expect(rows[1]).toMatchObject({
    accepted: true,
    content: "A new footpath",
  });
  expect(
    linkedContributionReviews({
      selected: contributions,
      targetType: "polis",
      previous: legacy,
    })[1],
  ).toMatchObject({ accepted: false, dismissed: true });
});

test("legacy uncommitted Gathering plans keep their responses unselected until Apply", () => {
  const gathering = {
    id: "g",
    title: "Gathering",
    conversationType: "gathering",
    status: "draft",
    contributions: [],
  } satisfies LinkedConversationSource;
  const planned: LinkedConversation = {
    ...link(gathering.id),
    selection: "specific",
    mappingInputMode: "planned",
  };
  const opened = {
    ...gathering,
    status: "open",
    contributions: [{ id: "trees", content: "Plant trees" }],
  } satisfies LinkedConversationSource;
  const settings = initialConversationSettings({ kind: "polis", title: "Map" });
  for (const saved of [planned, link(gathering.id)]) {
    settings.linkedConversation = saved;
    expect(
      selectedLinkedContributions({
        source: opened,
        link: saved,
        targetType: "polis",
      }),
    ).toEqual([]);
    expect(
      composeSetup({ settings, content: empty, linkedSource: opened }),
    ).toMatchObject({ seedOpinions: [] });
  }
  const selected = selectLinkedConversation({
    source: opened,
    targetType: "polis",
    selection: "specific",
    selectedIds: ["trees"],
    previous: planned,
  });
  expect(selected.reviews).toMatchObject([
    { id: "trees", accepted: true, content: "Plant trees" },
  ]);
  selected.reviews = [{ id: "trees", accepted: false, dismissed: true }];
  const reopened = selectLinkedConversation({
    source: opened,
    targetType: "polis",
    selection: "specific",
    selectedIds: ["trees"],
    previous: linkedConversationSchema.parse(selected),
  });
  expect(reopened.reviews).toMatchObject([{ id: "trees", accepted: true }]);
});

test("later responses can be generated explicitly without blocking publication or restoring removed statements", () => {
  const source = {
    id: "ideas",
    title: "Gathering",
    conversationType: "gathering",
    status: "draft",
    contributions: [],
  } satisfies LinkedConversationSource;
  const opened = {
    ...source,
    status: "open",
    contributions: [{ id: "bus", content: "Add buses" }],
  } satisfies LinkedConversationSource;
  const settings = initialConversationSettings({ kind: "polis", title: "Map" });
  const legacyOngoing = linkedConversationSchema.parse({
    ...link(source.id),
    selection: "all",
    mappingInputMode: "ongoing",
    mappingGeneration: { inputIds: [], readyAt: 0 },
  });
  const snapshot = selectLinkedConversation({
    source: opened,
    targetType: "polis",
    selection: "specific",
    selectedIds: ["bus"],
    now: 0,
  });
  const later = {
    ...opened,
    contributions: [
      ...opened.contributions,
      { id: "park", content: "Plant trees" },
    ],
  };
  settings.linkedConversation = snapshot;
  expect(
    composeSetup({ settings, content: empty, linkedSource: later }),
  ).toMatchObject({ seedOpinions: ["Add buses"] });
  expect(pendingMappingResponseIds({ source: later, link: snapshot })).toEqual([
    "park",
  ]);
  settings.linkedConversation = legacyOngoing;
  expect(
    composeSetup({ settings, content: empty, linkedSource: later }),
  ).toMatchObject({ seedOpinions: [] });
  expect(
    pendingMappingResponseIds({ source: later, link: legacyOngoing }),
  ).toEqual(["bus", "park"]);
  const live = generatePendingMappingStatements({
    source: later,
    link: snapshot,
  });
  expect(mappingGenerationStatus({ link: live, source: later, now: 0 })).toBe(
    "preparing",
  );
  expect(
    mappingGenerationStatus({ link: live, source: later, now: Infinity }),
  ).toBe("ready");
  const [bus] = linkedContributionReviews({
    selected: later.contributions,
    targetType: "polis",
    previous: live,
  });
  expect(live.reviews).toMatchObject([
    { id: "bus", accepted: true },
    { id: "park", accepted: true },
  ]);
  const removed = updateMappingStatementReview({
    link: live,
    current: bus,
    review: { id: bus.id, accepted: false },
  });
  expect(removed.selectedIds).toEqual(["park"]);
  // Saving the language while the excluded response is absent must not revive it later.
  settings.linkedConversation = selectLinkedConversation({
    source: { ...later, contributions: [later.contributions[1]] },
    targetType: "polis",
    previous: removed,
    selection: "specific",
    selectedIds: removed.selectedIds,
    mappingOutputLanguageCode: "fr",
    now: 0,
  });
  expect(
    composeSetup({ settings, content: empty, linkedSource: later }),
  ).toMatchObject({ seedOpinions: ["Plant trees"] });
  expect(
    pendingMappingResponseIds({
      source: later,
      link: settings.linkedConversation,
    }),
  ).toEqual([]);
});

test("linked readiness checks each saved setup, including inherited Gathering fields", () => {
  const root = draft();
  const middle = draft({ link: link(root.id) });
  middle.authoringContent = empty;
  const last = draft({ kind: "polis", link: link(middle.id) });
  const [ready] = project([last, middle, root]);
  expect(isLinkedSourceReady(ready)).toBe(true);
  for (const invalidRoot of [
    { ...root, authoringContent: empty },
    {
      ...root,
      editorSettings: {
        ...initialConversationSettings({ kind: "gathering", title: "A" }),
        settings: { emailUpdates: "ask" as const },
      },
    },
  ]) {
    const [child, parent] = project([last, middle, invalidRoot]);
    expect(isLinkedSourceReady(child)).toBe(false);
    expect(isLinkedSourceReady(parent)).toBe(false);
  }
  const invalidMapping = {
    ...last,
    authoringContent: {
      ...empty,
      statements: [{ id: "invalid", content: " " }],
    },
  };
  expect(isLinkedSourceReady(project([invalidMapping, middle, root])[0])).toBe(
    false,
  );
});

test("untouched drafts use the same title, Gathering fields and method requirements as Create", () => {
  for (const kind of ["gathering", "polis", "prioritizing"] as const) {
    const untouched = {
      ...draft({ kind }),
      editorSettings: undefined,
      authoringContent: undefined,
    };
    const editor = draftAuthoringInputs(untouched);
    const [source] = project([untouched]);
    expect(editor.settings.title.trim()).not.toBe("");
    expect(
      conversationSetupSchema.safeParse(composeSetup(editor)).success,
    ).toBe(kind !== "prioritizing");
    expect(isLinkedSourceReady(source)).toBe(kind !== "prioritizing");
    if (kind === "gathering") {
      expect(source.responseFormat).toEqual(editor.content.format);
      expect(source.contributions).toEqual([]);
    }
  }
});

test.each(["open", "closed"] as const)(
  "a frozen %s source still qualifies after an ancestor's draft becomes invalid",
  (status) => {
    const root = { ...draft(), authoringContent: empty };
    const frozen = createdProjectConversationSchema.parse({
      id: crypto.randomUUID(),
      createdAt,
      projectSlug,
      status,
      linkedConversation: link(root.id),
      setup: {
        title: "Amendment",
        description: "",
        conversationType: "gathering",
        responseFormat: format,
        responseVisibility: "facilitators",
        allowNewResponses: false,
      },
    });
    const last = draft({ kind: "polis", link: link(frozen.id) });
    const sources = projectLinkedConversationSources({
      drafts: [root, last],
      conversations: [frozen],
      projects: [],
      projectSlug,
      untitled: "Untitled",
    });
    expect(sources.map(isLinkedSourceReady)).toEqual([false, true, true]);
    expect(
      eligibleLinkedSources({
        sources,
        targetId: last.id,
        targetType: last.conversationType,
      }).some(({ id }) => id === frozen.id),
    ).toBe(true);
  },
);

test("missing and cyclic ancestors fail closed instead of becoming valid roots", () => {
  const first = draft();
  const second = draft({ link: link(first.id) });
  const circular = {
    ...first,
    editorSettings: {
      ...initialConversationSettings({ kind: "gathering", title: "A" }),
      linkedConversation: link(second.id),
    },
  };
  for (const sources of [project([second]), project([second, circular])]) {
    expect(sources.map(isLinkedSourceReady)).not.toContain(true);
    expect(
      eligibleLinkedSources({
        sources,
        targetId: crypto.randomUUID(),
        targetType: "polis",
      }),
    ).toEqual([]);
  }
});
