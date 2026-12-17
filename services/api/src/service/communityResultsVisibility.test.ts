import { describe, expect, it } from "vitest";
import { getCommunityResultsRestriction } from "./communityResultsVisibility.js";

describe("community results visibility", () => {
    it("withholds a close-only report whenever the activity is open", () => {
        expect(
            getCommunityResultsRestriction({
                visibility: "while_closed",
                isClosed: false,
            }),
        ).toBe("while_closed");
        expect(
            getCommunityResultsRestriction({
                visibility: "while_closed",
                isClosed: true,
            }),
        ).toBeUndefined();
    });

    it.each([false, true])(
        "keeps facilitator-only reports private and honors existing public readers (closed: %s)",
        (isClosed) => {
            expect(
                getCommunityResultsRestriction({
                    visibility: "facilitators_only",
                    isClosed,
                }),
            ).toBe("facilitators_only");
            expect(
                getCommunityResultsRestriction({
                    visibility: "everyone",
                    isClosed,
                }),
            ).toBeUndefined();
            expect(
                getCommunityResultsRestriction({ visibility: null, isClosed }),
            ).toBeUndefined();
        },
    );
});
