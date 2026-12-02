import { describe, expect, it } from "vitest";
import { buildCsvBuffer } from "./csv.js";
import { createExportParticipantMap } from "./participantMap.js";
import { buildCommentRows, commentHeaders } from "./comments.js";
import { validateCommentsCsv } from "../../polisCsvParser.js";

describe("buildCommentRows", () => {
    it("keeps a surviving seed's text and counts without linking its deleted administrator", () => {
        const participantMap = createExportParticipantMap();
        const rows = buildCommentRows({
            opinions: [
                {
                    authorId: null,
                    username: null,
                    isSeed: true,
                    content: "Project seed",
                    contentPlainText: "Project seed",
                    createdAt: new Date("2026-01-02T03:04:05.000Z"),
                    numAgrees: 2,
                    numDisagrees: 1,
                    numPasses: 0,
                    moderationAction: null,
                },
            ],
            participantMap,
        });
        expect(rows).toMatchObject([
            {
                "author-id": null,
                "author-name": "Seed statement",
                comment_text: "Project seed",
                agrees: 2,
                disagrees: 1,
                votes: 3,
            },
        ]);
        expect(
            participantMap.getOrCreateExportParticipantId({ userId: "active" }),
        ).toBe(0);
    });

    it("exports Sensemaker-compatible comment rows", async () => {
        const rows = buildCommentRows({
            opinions: [
                {
                    authorId: "user-1",
                    username: "river",
                    isSeed: false,
                    content: "<p>Hello, <strong>world</strong></p>",
                    contentPlainText: null,
                    createdAt: new Date("2026-01-02T03:04:05.000Z"),
                    numAgrees: 2,
                    numDisagrees: 3,
                    numPasses: 4,
                    moderationAction: null,
                },
            ],
            participantMap: createExportParticipantMap(),
        });

        const csvBuffer = await buildCsvBuffer({
            headers: commentHeaders,
            rows,
        });

        const csv = csvBuffer.toString("utf8");
        expect(csv.split("\n")).toEqual([
            "timestamp,datetime,comment-id,author-id,author-name,agrees,disagrees,passes,votes,moderated,comment_text",
            '1767323045,Fri Jan 02 03:04:05 GMT+0 2026,0,0,river,2,3,4,9,0,"Hello, world"',
        ]);
        await expect(validateCommentsCsv(csv)).resolves.toBeUndefined();
    });

    it("omits hidden opinions but keeps moved opinions as moderated", () => {
        const rows = buildCommentRows({
            opinions: [
                {
                    authorId: "user-1",
                    username: "facilitator",
                    isSeed: true,
                    content: "Visible",
                    contentPlainText: null,
                    createdAt: new Date("2026-01-02T03:04:05.000Z"),
                    numAgrees: 1,
                    numDisagrees: 0,
                    numPasses: 0,
                    moderationAction: null,
                },
                {
                    authorId: "user-2",
                    username: "willow",
                    isSeed: false,
                    content: "Moved",
                    contentPlainText: null,
                    createdAt: new Date("2026-01-02T03:05:05.000Z"),
                    numAgrees: 0,
                    numDisagrees: 1,
                    numPasses: 0,
                    moderationAction: "move",
                },
                {
                    authorId: "user-3",
                    username: "fern",
                    isSeed: false,
                    content: "Hidden",
                    contentPlainText: null,
                    createdAt: new Date("2026-01-02T03:06:05.000Z"),
                    numAgrees: 0,
                    numDisagrees: 0,
                    numPasses: 1,
                    moderationAction: "hide",
                },
            ],
            participantMap: createExportParticipantMap(),
        });

        expect(rows).toHaveLength(2);
        expect(rows[0]).toMatchObject({
            "author-id": 0,
            "author-name": "Seed statement",
        });
        expect(rows.map((row) => row.comment_text)).toEqual([
            "Visible",
            "Moved",
        ]);
        expect(rows[1]).toMatchObject({
            "comment-id": 1,
            moderated: -1,
            comment_text: "Moved",
        });
    });
});
