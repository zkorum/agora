import { describe, expect, it } from "vitest";

import { zodSerializableConversationDraft } from "./conversationDraft.schema";
import { createEmptyDraft } from "./conversationDraft.utils";

describe("zodSerializableConversationDraft", () => {
  it.each(["polis", "comparisons"])(
    "migrates a missing %s policy using the family default",
    (family) => {
      const { participantStatements, ...base } = createEmptyDraft();
      void participantStatements;
      const config =
        family === "polis"
          ? { conversationType: "polis", votingPresentation: "list" }
          : {
              conversationType: "prioritizing",
              prioritizationType: "comparisons",
              comparisonMethod: "bws",
            };
      expect(
        zodSerializableConversationDraft.parse({ ...base, ...config })
          .participantStatements
      ).toEqual({ supported: true, enabled: family === "polis" });
    }
  );
  it.each(["ranking", "maxdiff"])(
    "migrates a legacy %s draft without losing content",
    (conversationType) => {
      const draft = zodSerializableConversationDraft.parse({
        ...createEmptyDraft(),
        conversationType,
        rankingMode: "bws",
        seedOpinions: ["Existing statement"],
      });
      expect(draft).toMatchObject({
        conversationType: "prioritizing",
        prioritizationType: "comparisons",
        comparisonMethod: "bws",
        seedOpinions: ["Existing statement"],
      });
      expect(draft).not.toHaveProperty("rankingMode");
    }
  );
  it.each([
    { conversationType: "gathering" },
    {
      conversationType: "prioritizing",
      prioritizationType: "qv",
      creditPricing: "quadratic",
      allowOpposition: true,
    },
    {
      conversationType: "prioritizing",
      prioritizationType: "comparisons",
      comparisonMethod: "pairwise",
    },
  ])("rejects unsupported persisted configurations: %j", (config) => {
    expect(
      zodSerializableConversationDraft.safeParse({
        ...createEmptyDraft(),
        ...config,
      }).success
    ).toBe(false);
  });
  it.each([undefined, true, false])(
    "preserves the Email Updates override %s",
    (conversationEmailUpdateEnabledOverride) => {
      const draft = zodSerializableConversationDraft.parse({
        ...createEmptyDraft(),
        conversationEmailUpdateEnabledOverride,
      });

      expect(draft.conversationEmailUpdateEnabledOverride).toBe(
        conversationEmailUpdateEnabledOverride
      );
    }
  );
});
