import { expect, expectTypeOf, test } from "vitest";

import type {
  PostApiV1ConversationDraftComparisonsResolveResponse,
  PostApiV1ConversationDraftComparisonsSaveData,
  PostApiV1ConversationDraftGatheringResolveResponse,
  PostApiV1ConversationDraftGatheringSaveData,
  PostApiV1ConversationDraftMappingResolveResponse,
  PostApiV1ConversationDraftQvResolveResponse,
  PostApiV1ConversationDraftQvSaveData,
  PostApiV1ConversationDraftSettingsSaveData,
} from "#lib/api/generated/types.gen.js";
import { changedDraftItems } from "#lib/api/prioritizing-draft-items.js";

import {
  type MappingDraftChanges,
  reviewDraftSettings,
  reviewGatheringDraft,
  reviewMappingDraft,
  reviewPrioritizingDraft,
} from "./draft-edit-review.js";

type Live<T> = Extract<T, { kind: "draft" }>;
type Mapping = Live<PostApiV1ConversationDraftMappingResolveResponse>;
type Comparison = Live<PostApiV1ConversationDraftComparisonsResolveResponse>;
type Gathering = Live<PostApiV1ConversationDraftGatheringResolveResponse>;
type Qv = Live<PostApiV1ConversationDraftQvResolveResponse>;

test("the SDK's resolved editor data fits review and ready patches fit the save slots", () => {
  expectTypeOf<Mapping>().toExtend<
    Parameters<typeof reviewMappingDraft>[0]["current"]
  >();
  expectTypeOf<Comparison | Qv>().toExtend<
    Parameters<typeof reviewPrioritizingDraft>[0]["current"]
  >();
  expectTypeOf<Gathering>().toExtend<
    Parameters<typeof reviewGatheringDraft>[0]["current"]
  >();
  type GatheringSettings = Gathering & {
    projectParticipationMode: Gathering["project"]["participationMode"];
  };
  expectTypeOf<Mapping | Comparison | GatheringSettings | Qv>().toExtend<
    Parameters<typeof reviewDraftSettings>[0]["current"]
  >();
  expectTypeOf<Partial<Comparison["settings"]>>().toExtend<
    Parameters<typeof reviewDraftSettings>[0]["mine"]
  >();
  type PrioritizingChange =
    | PostApiV1ConversationDraftComparisonsSaveData["body"]["change"]
    | PostApiV1ConversationDraftQvSaveData["body"]["change"];
  expectTypeOf<PrioritizingChange>().toExtend<
    Parameters<typeof reviewPrioritizingDraft>[0]["mine"]
  >();
  expectTypeOf<
    PostApiV1ConversationDraftGatheringSaveData["body"]["change"]
  >().toExtend<Parameters<typeof reviewGatheringDraft>[0]["mine"]>();
  type Ready<T> = Extract<T, { kind: "ready" }>;
  expectTypeOf<
    Ready<ReturnType<typeof reviewPrioritizingDraft>>["changes"]
  >().toExtend<PrioritizingChange>();
  expectTypeOf<
    Ready<ReturnType<typeof reviewGatheringDraft>>["changes"]
  >().toExtend<PostApiV1ConversationDraftGatheringSaveData["body"]["change"]>();
  expectTypeOf<
    Ready<ReturnType<typeof reviewDraftSettings>>["changes"]
  >().toExtend<
    PostApiV1ConversationDraftSettingsSaveData["body"]["settings"]
  >();
});

const scope = {
  draftSlugId: "d".repeat(7),
  projectSlugId: "p".repeat(7),
  revision: 4,
};
const id = "a".repeat(22);
const original = {
  draft: {
    ...scope,
    conversationTitle: "Park",
    conversationBody: "<p>Opening</p>",
    votingPresentation: "list" as const,
    allowParticipantStatements: true,
    aiLabelingEnabled: false,
    preferredOpinionGroupCount: 3,
    communityResultsVisibility: "everyone" as const,
    seedOpinions: [{ draftSeedSlugId: id, content: "More trees" }],
  },
};

test("Mapping stages mixed choices, skips satisfied work and asks again against a later revision", () => {
  const current = {
    draft: {
      ...original.draft,
      revision: 6,
      conversationTitle: "Garden",
      conversationBody: "<p>Revised</p>",
      seedOpinions: [{ draftSeedSlugId: id, content: "More paths" }],
    },
  };
  const mine = {
    conversationTitle: "Woods",
    conversationBody: null,
    seeds: [{ kind: "removeSeedOpinion", draftSeedSlugId: id }],
  } satisfies MappingDraftChanges;
  const review = reviewMappingDraft({ original, current, mine });
  if (review.kind !== "conflict") throw new Error("Missing conflict");
  expect(review.conflicts.map((c) => c.key)).toEqual([
    "conversationTitle",
    "conversationBody",
    `seedOpinion:${id}`,
  ]);
  expect(review.resolve(new Map([["conversationTitle", "mine"]])).kind).toBe(
    "conflict",
  );
  const choice = review.resolve(
    new Map([
      ["conversationTitle", "mine"],
      ["conversationBody", "mine"],
      [`seedOpinion:${id}`, "current"],
    ]),
  );
  if (choice.kind !== "ready") throw new Error("Missing pending edit");
  expect(choice).toEqual({
    kind: "ready",
    expectedRevision: 6,
    changes: { conversationTitle: "Woods", conversationBody: null },
  });
  const newer = {
    draft: {
      ...current.draft,
      revision: 7,
      conversationTitle: "Lake",
      conversationBody: undefined,
    },
  };
  expect(
    reviewMappingDraft({
      original: current,
      current: newer,
      mine: choice.changes,
    }),
  ).toMatchObject({
    kind: "conflict",
    conflicts: [{ original: "Garden", current: "Lake", mine: "Woods" }],
  });
  expect(mine.seeds).toHaveLength(1);
});

test("Mapping keeps a separate insertion without replaying an already applied edit", () => {
  const updated = { draftSeedSlugId: id, content: "More fruit" };
  const addition = {
    kind: "seedOpinion",
    draftSeedSlugId: "b".repeat(22),
    content: "More paths",
  } satisfies NonNullable<MappingDraftChanges["seeds"]>[number];
  const current = {
    draft: {
      ...original.draft,
      revision: 7,
      conversationTitle: "Garden",
      seedOpinions: [updated],
    },
  };
  expect(
    reviewMappingDraft({
      original,
      current,
      mine: {
        conversationTitle: "Park",
        seeds: [{ kind: "seedOpinion", ...updated }, addition],
      },
    }),
  ).toEqual({
    kind: "ready",
    expectedRevision: 7,
    changes: { seeds: [addition] },
  });
});

test("a removed Mapping seed cannot be recreated, even by choosing mine", () => {
  const current = {
    draft: { ...original.draft, revision: 5, seedOpinions: [] },
  };
  const review = reviewMappingDraft({
    original,
    current,
    mine: {
      seeds: [
        { kind: "seedOpinion", draftSeedSlugId: id, content: "More fruit" },
      ],
    },
  });
  if (review.kind !== "conflict") throw new Error("Missing conflict");
  expect(review.conflicts[0]).toMatchObject({
    mineUnavailable: "removed",
    current: undefined,
    mine: "More fruit",
  });
  const key = review.conflicts[0].key;
  expect(review.resolve(new Map([[key, "mine"]])).kind).toBe("conflict");
  expect(review.resolve(new Map([[key, "current"]])).kind).toBe("satisfied");
  expect(
    reviewMappingDraft({
      original,
      current,
      mine: { seeds: [{ kind: "removeSeedOpinion", draftSeedSlugId: id }] },
    }).kind,
  ).toBe("satisfied");
});

function ranked(ids: string[]) {
  return {
    draft: {
      ...scope,
      draftSeedItemSlugIds: ids,
      change: {
        conversationTitle: "Park",
        allowOpposition: false,
        communityResultsVisibility: "while_closed" as const,
        seedItems: ids.map((value) => `<p>${value}</p>`),
      },
    },
  };
}

test.each(["pairwise", "bws"] as const)(
  "%s keeps concurrent additions and a changed peer, dropping only removed IDs from the order",
  (comparisonMethod) => {
    const rows = ["a", "b", "c"].map((id) => ({ id, content: `<p>${id}</p>` }));
    const base = {
      ...scope,
      draftSeedItemSlugIds: ["a", "b", "c"],
      change: {
        conversationTitle: "Park",
        comparisonMethod,
        allowParticipantStatements: false,
        communityResultsVisibility: "everyone" as const,
        seedItems: rows.map((row) => row.content),
      },
    };
    const patch = changedDraftItems({
      before: rows,
      after: [rows[2], rows[1], { id: "a", content: "My edit" }],
    });
    const current = {
      ...base,
      revision: 5,
      draftSeedItemSlugIds: ["a", "x", "c"],
      change: {
        ...base.change,
        seedItems: ["<p>a</p>", "New", "Their edit"],
        conversationTitle: "Garden",
      },
    };
    expect(
      reviewPrioritizingDraft({
        original: { draft: base },
        current: { draft: current },
        mine: { ...patch, conversationTitle: "Park", comparisonMethod },
      }),
    ).toEqual({
      kind: "ready",
      expectedRevision: 5,
      changes: {
        items: [{ kind: "save", draftSeedItemSlugId: "a", content: "My edit" }],
        itemOrder: ["c", "a"],
      },
    });
  },
);

test("a first method selection competes with a different choice but not the participation toggle", () => {
  const base = {
    draft: {
      ...scope,
      draftSeedItemSlugIds: [],
      change: {
        conversationTitle: "Park",
        allowParticipantStatements: false,
        communityResultsVisibility: "everyone" as const,
        seedItems: [],
      },
    },
  };
  const current = {
    draft: {
      ...base.draft,
      revision: 5,
      change: { ...base.draft.change, comparisonMethod: "pairwise" },
    },
  } satisfies Pick<Comparison, "draft">;
  const review = reviewPrioritizingDraft({
    original: base,
    current,
    mine: { comparisonMethod: "bws", allowParticipantStatements: true },
  });
  if (review.kind !== "conflict") throw new Error("Missing method review");
  expect(review.resolve(new Map([["comparisonMethod", "current"]]))).toEqual({
    kind: "ready",
    expectedRevision: 5,
    changes: { allowParticipantStatements: true },
  });
});

test("QV resolves competing order separately from competing content and keeps an unrelated switch", () => {
  const base = ranked(["a", "b", "c"]);
  const current = ranked(["b", "a", "c"]);
  current.draft.revision++;
  current.draft.change.seedItems[1] = "Edited";
  const review = reviewPrioritizingDraft({
    original: base,
    current,
    mine: {
      allowOpposition: true,
      items: [
        { kind: "remove", draftSeedItemSlugId: "c" },
        { kind: "save", draftSeedItemSlugId: "a", content: "Mine" },
      ],
    },
  });
  if (review.kind !== "conflict") throw new Error("Missing edit conflict");
  expect(review.resolve(new Map([["item:a", "current"]]))).toEqual({
    kind: "ready",
    expectedRevision: 5,
    changes: {
      allowOpposition: true,
      items: [{ kind: "remove", draftSeedItemSlugId: "c" }],
    },
  });
  const order = reviewPrioritizingDraft({
    original: base,
    current,
    mine: {
      allowOpposition: true,
      itemOrder: ["a", "c", "b"],
      items: [{ kind: "save", draftSeedItemSlugId: "a", content: "Mine" }],
    },
  });
  if (order.kind !== "conflict") throw new Error("Missing order conflict");
  expect(order.conflicts.map((row) => row.key)).toEqual([
    "item:a",
    "itemOrder",
  ]);
  expect(
    order.resolve(
      new Map([
        ["item:a", "current"],
        ["itemOrder", "mine"],
      ]),
    ),
  ).toEqual({
    kind: "ready",
    expectedRevision: 5,
    changes: { allowOpposition: true, itemOrder: ["a", "c", "b"] },
  });
});

test("inserting into a reordered list never reverts a peer move", () => {
  const base = ranked(["a", "b", "c"]);
  const current = ranked(["c", "a", "b"]);
  const addition = {
    kind: "save",
    draftSeedItemSlugId: "d",
    content: "<p>d</p>",
  } satisfies NonNullable<
    PostApiV1ConversationDraftQvSaveData["body"]["change"]["items"]
  >[number];
  const mine = { items: [addition], itemOrder: ["a", "d", "b", "c"] };
  expect(
    reviewPrioritizingDraft({ original: base, current, mine }),
  ).toMatchObject({
    kind: "ready",
    changes: { itemOrder: ["c", "d", "a", "b"] },
  });
  expect(
    reviewPrioritizingDraft({
      original: base,
      current: ranked(["c", "d", "a", "b"]),
      mine,
    }),
  ).toEqual({ kind: "satisfied" });
  const alreadyAdded = ranked(["a", "b", "c", "d"]);
  const moved = reviewPrioritizingDraft({
    original: base,
    current: alreadyAdded,
    mine,
  });
  if (moved.kind !== "conflict") throw new Error("Missing placement review");
  expect(moved.conflicts).toMatchObject([{ key: "itemOrder" }]);
  expect(moved.resolve(new Map([["itemOrder", "current"]]))).toEqual({
    kind: "satisfied",
  });
  expect(moved.resolve(new Map([["itemOrder", "mine"]]))).toEqual({
    kind: "ready",
    expectedRevision: 4,
    changes: { itemOrder: mine.itemOrder },
  });
  const collision = reviewPrioritizingDraft({
    original: base,
    current: alreadyAdded,
    mine: {
      ...mine,
      items: [{ ...addition, content: "Different item" }],
    },
  });
  if (collision.kind !== "conflict") throw new Error("Missing identity review");
  expect(collision.conflicts).toMatchObject([
    { key: "item:d", mineUnavailable: "identity" },
  ]);
  expect(collision.resolve(new Map([["item:d", "current"]]))).toEqual({
    kind: "satisfied",
  });
  expect(
    reviewPrioritizingDraft({
      original: base,
      current,
      mine,
      retiredIds: new Set(["d"]),
    }),
  ).toMatchObject({
    kind: "conflict",
    conflicts: [{ mineUnavailable: "removed" }],
  });
});

test("rejects older snapshots, cross-draft comparison and ambiguous identities", () => {
  const base = ranked(["a", "b"]);
  const mine = { conversationTitle: "Edited" };
  for (const draft of [
    { ...base.draft, revision: 3 },
    { ...base.draft, draftSlugId: "other" },
    { ...base.draft, projectSlugId: "other" },
    { ...base.draft, draftSeedItemSlugIds: ["a", "a"] },
    { ...base.draft, draftSeedItemSlugIds: ["a"] },
  ]) {
    expect(
      reviewPrioritizingDraft({ original: base, current: { draft }, mine })
        .kind,
    ).toBe("blocked");
  }
});

const fieldId = crypto.randomUUID();
const setup = {
  responseFormat: [
    { fieldId, label: "Park", characterLimit: 240, required: true },
  ],
};
const gathering: Pick<Gathering, "draft"> = {
  draft: {
    ...scope,
    change: {
      conversationTitle: "Park",
      ...setup,
      allowNewResponses: true,
      responseVisibility: "everyone",
      participation: { participationModeSettingsSource: "project_inherited" },
      languageChoice: { source: "project_inherited" },
    },
  },
};

test("Gathering resolves competing formats independently of moderation", () => {
  const current = {
    draft: {
      ...gathering.draft,
      revision: 6,
      change: {
        ...gathering.draft.change,
        responseFormat: [{ ...setup.responseFormat[0], label: "Place" }],
      },
    },
  };
  const responseSetup = {
    responseFormat: [{ ...setup.responseFormat[0], label: "Woods" }],
  };
  const review = reviewGatheringDraft({
    original: gathering,
    current,
    mine: { responseSetup, preModerationEnabledOverride: true },
  });
  if (review.kind !== "conflict") throw new Error("Missing group conflict");
  expect(review.conflicts).toMatchObject([
    { key: "responseSetup", mine: responseSetup, original: setup },
  ]);
  expect(review.resolve(new Map([["responseSetup", "current"]]))).toEqual({
    kind: "ready",
    expectedRevision: 6,
    changes: { preModerationEnabledOverride: true },
  });
  expect(review.resolve(new Map([["responseSetup", "mine"]]))).toEqual({
    kind: "ready",
    expectedRevision: 6,
    changes: { preModerationEnabledOverride: true, responseSetup },
  });
  expect(
    reviewGatheringDraft({
      original: gathering,
      current: gathering,
      mine: { responseSetup: { responseFormat: [] } },
    }),
  ).toEqual({ kind: "blocked", reason: "response-setup" });
});

test("Gathering doesn't retarget source closure or restore a disappeared field", () => {
  const source = {
    eligibleResponseCount: 1,
    conversationSlugId: "source01",
    responseVisibility: "everyone",
    title: "Park",
  } satisfies NonNullable<Gathering["amendmentSource"]>;
  const current = {
    ...gathering,
    amendmentSource: { ...source, conversationSlugId: "source02" },
  };
  expect(
    reviewGatheringDraft({
      original: gathering,
      current: gathering,
      mine: { allowNewResponses: false },
    }),
  ).toEqual({ kind: "blocked", reason: "source" });
  expect(
    reviewGatheringDraft({
      original: current,
      current,
      mine: { allowNewResponses: false },
    }),
  ).toMatchObject({ kind: "ready", changes: { allowNewResponses: false } });
  expect(
    reviewGatheringDraft({
      original: { ...gathering, amendmentSource: source },
      current,
      mine: { closeSourceOnPublish: true },
    }),
  ).toEqual({ kind: "blocked", reason: "source" });
  const restricted = {
    ...current,
    draft: {
      ...gathering.draft,
      change: { ...gathering.draft.change, responseVisibility: "facilitators" },
    },
    amendmentSource: { ...source, responseVisibility: "facilitators" },
  } satisfies Pick<Gathering, "draft" | "amendmentSource">;
  expect(
    reviewGatheringDraft({
      original: restricted,
      current: restricted,
      mine: { responseVisibility: "everyone" },
    }),
  ).toEqual({ kind: "blocked", reason: "source" });
  const removed = {
    draft: {
      ...gathering.draft,
      change: {
        ...gathering.draft.change,
        responseFormat: [],
      },
    },
  };
  expect(
    reviewGatheringDraft({
      original: gathering,
      current: removed,
      mine: {
        responseSetup: {
          responseFormat: [{ ...setup.responseFormat[0], label: "Place" }],
        },
      },
    }),
  ).toMatchObject({
    kind: "conflict",
    conflicts: [{ mineUnavailable: "removed" }],
  });
});

test("Gathering compares standalone visibility without collapsing the while-closed policy", () => {
  const current = {
    draft: {
      ...gathering.draft,
      change: {
        ...gathering.draft.change,
        responseVisibility: "facilitators",
        communityResultsVisibility: "while_closed",
      },
    },
  } satisfies Pick<Gathering, "draft">;
  const review = reviewGatheringDraft({
    original: gathering,
    current,
    mine: { communityResultsVisibility: "facilitators_only" },
  });
  expect(review).toMatchObject({
    kind: "conflict",
    conflicts: [
      {
        key: "communityResultsVisibility",
        original: "everyone",
        current: "while_closed",
        mine: "facilitators_only",
      },
    ],
  });
});

const settings: Pick<
  Comparison,
  "defaults" | "settings" | "projectParticipationMode"
> & {
  draft: typeof scope;
} = {
  draft: scope,
  projectParticipationMode: "email_verification",
  defaults: {
    directoryVisibility: "unlisted",
    preModerationEnabled: false,
    language: { dynamicTranslationEnabled: false, additionalLanguageCodes: [] },
    emailUpdatesEnabled: false,
    hasContactEmail: true,
    canConfigureEmailUpdates: true,
  },
  settings: {
    participation: { participationModeSettingsSource: "project_inherited" },
    language: { languageSettingsSource: "project_inherited" },
    preModerationEnabledOverride: true,
    conversationEmailUpdateEnabledOverride: null,
    surveyConfig: null,
    isIndexed: false,
  },
};

test("legacy drafts share when closed without overriding concurrent listing changes", () => {
  const current = {
    ...settings,
    settings: { ...settings.settings, isIndexed: true, shareWhenClosed: true },
  };
  expect(
    reviewDraftSettings({
      original: settings,
      current,
      mine: { shareWhenClosed: false },
    }),
  ).toEqual({
    kind: "ready",
    expectedRevision: current.draft.revision,
    changes: { shareWhenClosed: false },
  });
  expect(
    reviewDraftSettings({
      original: settings,
      current: settings,
      mine: { shareWhenClosed: true },
    }),
  ).toEqual({ kind: "satisfied" });
});

test("legacy drafts retain partial email reach but recheck the combined participation and email choices", () => {
  const legacy: typeof settings = {
    ...settings,
    projectParticipationMode: "guest",
    defaults: { ...settings.defaults, emailUpdatesEnabled: true },
  };
  expect(
    reviewDraftSettings({
      original: legacy,
      current: legacy,
      mine: { isIndexed: true },
    }),
  ).toMatchObject({ kind: "ready", changes: { isIndexed: true } });
  const review = reviewDraftSettings({
    original: legacy,
    current: {
      ...legacy,
      settings: {
        ...legacy.settings,
        conversationEmailUpdateEnabledOverride: true,
      },
    },
    mine: {
      participation: {
        participationModeSettingsSource: "conversation_override",
        participationMode: "guest",
      },
      conversationEmailUpdateEnabledOverride: false,
    },
  });
  if (review.kind !== "conflict") throw new Error("Missing email conflict");
  const field = "conversationEmailUpdateEnabledOverride";
  expect(review.resolve(new Map([[field, "current"]]))).toEqual({
    kind: "blocked",
    reason: "email-verification",
  });
  expect(review.resolve(new Map([[field, "mine"]]))).toMatchObject({
    kind: "ready",
    changes: { conversationEmailUpdateEnabledOverride: false },
  });
});

test("settings keep inheritance, compare language as a set, and require explicit choices for approval and participation", () => {
  const current: typeof settings = {
    ...settings,
    draft: { ...scope, revision: 9 },
    settings: {
      ...settings.settings,
      participation: {
        participationModeSettingsSource: "conversation_override",
        participationMode: "guest",
      },
      language: {
        languageSettingsSource: "conversation_override",
        multilingualSetting: {
          dynamicTranslationEnabled: true,
          additionalLanguageCodes: ["fr", "de"],
        },
      },
      preModerationEnabledOverride: false,
      isIndexed: true,
    },
  };
  const review = reviewDraftSettings({
    original: settings,
    current,
    mine: {
      participation: {
        participationModeSettingsSource: "conversation_override",
        participationMode: "account_required",
      },
      language: {
        languageSettingsSource: "conversation_override",
        multilingualSetting: {
          dynamicTranslationEnabled: true,
          additionalLanguageCodes: ["de", "fr"],
        },
      },
      preModerationEnabledOverride: null,
      isIndexed: false,
      conversationEmailUpdateEnabledOverride: false,
    },
  });
  if (review.kind !== "conflict") throw new Error("Missing Settings review");
  expect(review.conflicts.map((row) => row.key)).toEqual([
    "participation",
    "preModerationEnabledOverride",
  ]);
  expect(
    review.resolve(
      new Map([
        ["participation", "current"],
        ["preModerationEnabledOverride", "mine"],
      ]),
    ),
  ).toEqual({
    kind: "ready",
    expectedRevision: 9,
    changes: {
      preModerationEnabledOverride: null,
      conversationEmailUpdateEnabledOverride: false,
    },
  });
});

test("a concurrent switch to QV needs explicit discard of staged approval", () => {
  const review = reviewDraftSettings({
    original: settings,
    current: {
      ...settings,
      settings: {
        ...settings.settings,
        preModerationEnabledOverride: undefined,
      },
    },
    mine: { preModerationEnabledOverride: null },
  });
  if (review.kind !== "conflict") throw new Error("Missing approval conflict");
  expect(review.conflicts).toMatchObject([
    { key: "preModerationEnabledOverride", mineUnavailable: "removed" },
  ]);
  expect(
    review.resolve(new Map([["preModerationEnabledOverride", "current"]])),
  ).toEqual({ kind: "satisfied" });
});

test("settings check current configuration permissions, inherited email prerequisites and unsupported QV approval", () => {
  const mine = { conversationEmailUpdateEnabledOverride: true };
  for (const defaults of [
    { ...settings.defaults, hasContactEmail: false },
    { ...settings.defaults, canConfigureEmailUpdates: false },
  ]) {
    expect(
      reviewDraftSettings({
        original: settings,
        current: { ...settings, defaults },
        mine,
      }).kind,
    ).toBe("blocked");
  }
  const qv = {
    ...settings,
    settings: { ...settings.settings, preModerationEnabledOverride: undefined },
  };
  expect(
    reviewDraftSettings({
      original: qv,
      current: qv,
      mine: { preModerationEnabledOverride: true },
    }),
  ).toEqual({ kind: "blocked", reason: "unsupported" });
});

type Question = NonNullable<
  Comparison["settings"]["surveyConfig"]
>["questions"][number];
const first: Question = {
  questionSlugId: "question",
  questionType: "choice",
  questionText: "Which park?",
  displayOrder: 0,
  choiceDisplay: "auto",
  constraints: { type: "choice", minSelections: 1, maxSelections: 1 },
  isPublicAggregateSuppressionEnabled: false,
  isRequired: true,
  options: [
    { optionSlugId: "option01", optionText: "North", displayOrder: 0 },
    { optionSlugId: "option02", optionText: "South", displayOrder: 1 },
  ],
};
const second: Question = {
  ...first,
  questionSlugId: "question2",
  questionText: "Where next?",
  displayOrder: 1,
  options: first.options.map(({ optionText, displayOrder }) => ({
    optionText,
    displayOrder,
  })),
};
function survey(...questions: Question[]) {
  return {
    ...settings,
    settings: { ...settings.settings, surveyConfig: { questions } },
  };
}

test("a write-in setting alone is a survey edit and conflicts with a concurrent option change", () => {
  const withText = {
    ...first,
    options: [{ ...first.options[0], allowsText: true }, first.options[1]],
  };
  const original = survey(first);
  const mine = { surveyConfig: { questions: [withText] } };
  expect(reviewDraftSettings({ original, current: original, mine })).toEqual({
    kind: "ready",
    expectedRevision: 4,
    changes: mine,
  });
  const renamed = {
    ...first,
    options: [{ ...first.options[0], optionText: "West" }, first.options[1]],
  };
  expect(
    reviewDraftSettings({ original, current: survey(renamed), mine }),
  ).toMatchObject({
    kind: "conflict",
    conflicts: [{ key: "surveyQuestion:question" }],
  });
});

test("a draft survey keeps a concurrent reorder and question edit across an independent semantic change", () => {
  const edited = {
    ...first,
    questionText: "Choose a location",
    textChangeIsSemantic: true,
  };
  const other = { ...second, displayOrder: 0, isRequired: false };
  const review = reviewDraftSettings({
    original: survey(first, second),
    current: survey(other, { ...first, displayOrder: 1 }),
    mine: { surveyConfig: { questions: [edited, second] } },
  });
  expect(review).toEqual({
    kind: "ready",
    expectedRevision: 4,
    changes: {
      surveyConfig: { questions: [other, { ...edited, displayOrder: 1 }] },
    },
  });
});

test("survey order and question choices are independent; removed IDs and suppressed results remain protected", () => {
  const edited = { ...first, questionText: "New prompt" };
  const mine = {
    surveyConfig: { questions: [edited, { ...second, isRequired: false }] },
  };
  const removed = reviewDraftSettings({
    original: survey(first, second),
    current: survey(second),
    mine,
  });
  if (removed.kind !== "conflict") throw new Error("Missing membership review");
  expect(removed.conflicts).toMatchObject([
    { key: "surveyConfig", mineUnavailable: "removed" },
  ]);
  expect(removed.resolve(new Map([["surveyConfig", "current"]]))).toMatchObject(
    {
      kind: "ready",
      changes: {
        surveyConfig: { questions: [{ ...second, isRequired: false }] },
      },
    },
  );
  const replacement = {
    optionSlugId: "option03",
    optionText: "West",
    displayOrder: 0,
  };
  for (const [current, restriction] of [
    [
      survey({ ...first, options: [replacement, first.options[1]] }, second),
      "removed",
    ],
    [
      survey({ ...first, isPublicAggregateSuppressionEnabled: true }, second),
      "privacy",
    ],
  ] as const) {
    const review = reviewDraftSettings({
      original: survey(first, second),
      current,
      mine,
    });
    expect(review).toMatchObject({
      kind: "conflict",
      conflicts: [
        { key: "surveyQuestion:question", mineUnavailable: restriction },
      ],
    });
  }
});

test("anonymous survey questions compete as a group, never by editor index", () => {
  const anonymous = { ...second, questionSlugId: undefined };
  const current = survey({ ...anonymous, questionText: "Elsewhere?" });
  const mine = {
    surveyConfig: { questions: [{ ...anonymous, isRequired: false }] },
  };
  const review = reviewDraftSettings({
    original: survey(anonymous),
    current,
    mine,
  });
  if (review.kind !== "conflict") throw new Error("Missing group review");
  expect(review.resolve(new Map([["surveyConfig", "mine"]]))).toEqual({
    kind: "ready",
    expectedRevision: 4,
    changes: mine,
  });
  expect(review.resolve(new Map([["surveyConfig", "current"]]))).toEqual({
    kind: "satisfied",
  });
});
