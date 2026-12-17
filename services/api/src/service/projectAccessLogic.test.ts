import { describe, expect, it } from "vitest";
import { getConversationCreateEmailUpdateConfiguration } from "@/service/projectAccessLogic.js";

describe("getConversationCreateEmailUpdateConfiguration", () => {
    it("offers authorized No Project settings off before a container exists", () => {
        expect(
            getConversationCreateEmailUpdateConfiguration({
                canConfigure: true,
                participantContactEmail: undefined,
                scopeDefaultEnabled: undefined,
            }),
        ).toEqual({
            canConfigure: true,
            hasParticipantContactEmail: false,
            scopeDefaultEnabled: false,
        });
    });

    it("reports when an existing scope can be enabled", () => {
        expect(
            getConversationCreateEmailUpdateConfiguration({
                canConfigure: true,
                participantContactEmail: "updates@example.com",
                scopeDefaultEnabled: true,
            }),
        ).toEqual({
            canConfigure: true,
            hasParticipantContactEmail: true,
            scopeDefaultEnabled: true,
        });
    });
});
