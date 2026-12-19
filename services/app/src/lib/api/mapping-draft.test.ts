import { QueryClient } from "@tanstack/svelte-query";
import { expect, it, vi } from "vitest";

import { createApiClient } from "./create-api-client.js";
import {
  confirmsMappingDraftChange,
  mappingDraftQuery,
  saveMappingDraft,
} from "./mapping-draft.js";
import { mappingDraftPreviewQuery } from "./mapping-draft-preview.js";

const mappingOptions = {
  votingPresentation: "list",
  allowParticipantStatements: true,
  aiLabelingEnabled: true,
  preferredOpinionGroupCount: null,
  communityResultsVisibility: "everyone",
} as const;

it("confirms a Mapping batch only when the description and every seed operation match", () => {
  const first = "tR4eeOTjts8T-Yin-MockQ";
  const second = "BafzgbPSpj6T8zu1KzsxoA";
  const draft = {
    ...mappingOptions,
    draftSlugId: "map_001",
    projectSlugId: "mEiwYH9",
    revision: 3,
    conversationTitle: "Neighborhood meeting",
    seedOpinions: [{ draftSeedSlugId: first, content: "<p>School</p>" }],
  };
  const change = {
    kind: "batch",
    preferredOpinionGroupCount: null,
    aiLabelingEnabled: true,
    conversationBody: null,
    seeds: [
      { kind: "seedOpinion", draftSeedSlugId: first, content: "<p>School</p>" },
      { kind: "removeSeedOpinion", draftSeedSlugId: second },
    ],
  } satisfies Parameters<typeof confirmsMappingDraftChange>[0]["change"];
  expect(confirmsMappingDraftChange({ draft, change })).toBe(true);
  expect(
    confirmsMappingDraftChange({
      draft: { ...draft, preferredOpinionGroupCount: 3 },
      change,
    }),
  ).toBe(false);
  const withBody = { ...draft, conversationBody: "<p>Before</p>" };
  expect(confirmsMappingDraftChange({ draft: withBody, change })).toBe(false);
  expect(
    confirmsMappingDraftChange({
      draft: withBody,
      change: { kind: "title", conversationTitle: draft.conversationTitle },
    }),
  ).toBe(true);
  expect(
    confirmsMappingDraftChange({
      draft,
      change: { ...change, conversationBody: "<p>After</p>" },
    }),
  ).toBe(false);
  expect(
    confirmsMappingDraftChange({
      draft: {
        ...draft,
        seedOpinions: [
          ...draft.seedOpinions,
          { draftSeedSlugId: second, content: "<p>Park</p>" },
        ],
      },
      change,
    }),
  ).toBe(false);
});

it("rejects a write response with different wording for the same seed", () => {
  const draftSeedSlugId = "tR4eeOTjts8T-Yin-MockQ";
  expect(
    confirmsMappingDraftChange({
      draft: {
        ...mappingOptions,
        draftSlugId: "map_001",
        projectSlugId: "mEiwYH9",
        revision: 2,
        conversationTitle: "Neighborhood meeting",
        seedOpinions: [{ draftSeedSlugId, content: "<p>Other wording</p>" }],
      },
      change: {
        kind: "seedOpinion",
        draftSeedSlugId,
        content: "<p>My wording</p>",
      },
    }),
  ).toBe(false);
});

const editorSettings = {
  projectParticipationMode: "guest",
  defaults: {
    directoryVisibility: "listed",
    preModerationEnabled: false,
    emailUpdatesEnabled: false,
    canConfigureEmailUpdates: true,
    hasContactEmail: false,
    language: { additionalLanguageCodes: [], dynamicTranslationEnabled: false },
  },
  settings: {
    participation: { participationModeSettingsSource: "project_inherited" },
    language: { languageSettingsSource: "project_inherited" },
    surveyConfig: null,
    isIndexed: true,
    conversationEmailUpdateEnabledOverride: null,
    preModerationEnabledOverride: null,
  },
};

it("does not cache a batch revision alongside the previous Settings", async () => {
  const cache = new QueryClient();
  const draft = {
    ...mappingOptions,
    draftSlugId: "map_001",
    projectSlugId: "tR4eeOT",
    conversationTitle: "Neighborhood meeting",
    revision: 1,
    seedOpinions: [],
  };
  const conversationBody = "<p>A <strong>new</strong> description</p>";
  const opening = { ...editorSettings, kind: "draft", draft };
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(opening))
      .mockResolvedValueOnce(
        Response.json({ ...draft, revision: 2, conversationBody }),
      ),
  });
  const getUserId = () => "facilitator";
  const options = mappingDraftQuery({
    client,
    getUserId,
    draftSlugId: draft.draftSlugId,
    locale: "en",
    onSessionError: vi.fn(),
  });
  try {
    await cache.query(options);
    await saveMappingDraft({
      cache,
      client,
      getUserId,
      body: {
        draftSlugId: draft.draftSlugId,
        saveId: crypto.randomUUID(),
        expectedRevision: draft.revision,
        change: { kind: "batch", conversationBody },
        settings: { isIndexed: false },
      },
    });
    expect(cache.getQueryData(options.queryKey)).toEqual(opening);
  } finally {
    cache.clear();
  }
});

it.each(["editor", "preview"] as const)(
  "a denied %s read clears private content across views and cancels older replies",
  async (deniedView) => {
    const cache = new QueryClient();
    const draftSlugId = "map_001";
    const draft = {
      revision: 1,
      conversationTitle: "Neighborhood meeting",
      seedOpinions: [],
    };
    const editorData = {
      ...editorSettings,
      kind: "draft",
      draft: {
        ...mappingOptions,
        ...draft,
        draftSlugId,
        projectSlugId: "tR4eeOT",
      },
    };
    const previewData = {
      ...draft,
      kind: "draft",
      linkedSeedOpinions: [],
      votingPresentation: "list",
      allowParticipantStatements: true,
      participationMode: "guest",
      emailUpdatesEnabled: false,
      project: {
        title: "Neighborhood",
        preModerationEnabled: false,
        emailUpdatesEnabled: false,
        attributions: [],
      },
    };
    const otherData = deniedView === "editor" ? previewData : editorData;
    const started = Promise.withResolvers<undefined>();
    const delayed = Promise.withResolvers<Response>();
    const client = createApiClient({
      apiOrigin: new URL("https://api.example"),
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json(otherData))
        .mockImplementationOnce(() => {
          started.resolve(undefined);
          return delayed.promise;
        })
        .mockResolvedValueOnce(Response.json({ kind: "unavailable" })),
    });
    const args = {
      client,
      getUserId: () => "facilitator",
      draftSlugId,
      open: true,
      onSessionError: vi.fn(),
    };
    const editor = mappingDraftQuery({ ...args, locale: "en" });
    const preview = mappingDraftPreviewQuery({ ...args, locale: "fr" });
    try {
      const readOther = () =>
        deniedView === "editor" ? cache.query(preview) : cache.query(editor);
      expect(await readOther()).toEqual(otherData);
      const refreshing = Promise.allSettled([readOther()]);
      await started.promise;
      if (deniedView === "editor") await cache.query(editor);
      else await cache.query(preview);
      delayed.resolve(Response.json(otherData));
      await refreshing;
      for (const { queryKey } of [editor, preview])
        expect(cache.getQueryData(queryKey)).toEqual({ kind: "unavailable" });
    } finally {
      cache.clear();
    }
  },
);

it.each(["older draft", "access denied"])(
  "a signed read that finishes after a save: %s",
  async (reply) => {
    const cache = new QueryClient();
    const initial = {
      ...mappingOptions,
      draftSlugId: "map_001",
      projectSlugId: "tR4eeOT",
      conversationTitle: "Neighborhood meeting",
      revision: 1,
      seedOpinions: [],
    };
    const saved = {
      ...initial,
      revision: 2,
      seedOpinions: [
        {
          draftSeedSlugId: "tR4eeOTjts8T-Yin-MockQ",
          content: "<p>New stop</p>",
        },
      ],
    };
    const started = Promise.withResolvers<undefined>();
    const delayed = Promise.withResolvers<Response>();
    const client = createApiClient({
      apiOrigin: new URL("https://api.example"),
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          Response.json({ ...editorSettings, kind: "draft", draft: initial }),
        )
        .mockImplementationOnce(() => {
          started.resolve(undefined);
          return delayed.promise;
        })
        .mockResolvedValueOnce(Response.json(saved)),
    });
    const getUserId = () => "facilitator";
    const options = mappingDraftQuery({
      client,
      getUserId,
      draftSlugId: initial.draftSlugId,
      locale: "en",
      onSessionError: vi.fn(),
    });
    try {
      await cache.query(options);
      const refreshing = cache.query(options);
      await started.promise;
      await saveMappingDraft({
        cache,
        client,
        getUserId,
        body: {
          draftSlugId: initial.draftSlugId,
          saveId: crypto.randomUUID(),
          expectedRevision: initial.revision,
          change: {
            kind: "seedOpinion",
            draftSeedSlugId: "tR4eeOTjts8T-Yin-MockQ",
            content: "<p>New stop</p>",
          },
        },
      });
      delayed.resolve(
        reply === "older draft"
          ? Response.json({ ...editorSettings, kind: "draft", draft: initial })
          : new Response(null, { status: 403 }),
      );
      await refreshing;
      expect(cache.getQueryData(options.queryKey)).toEqual(
        reply === "older draft"
          ? { ...editorSettings, kind: "draft", draft: saved }
          : { kind: "unavailable" },
      );
    } finally {
      cache.clear();
    }
  },
);
