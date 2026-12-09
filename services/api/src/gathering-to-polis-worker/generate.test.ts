import { expect, it, vi } from "vitest";
import { generateSeedSuggestions } from "./generate.js";
import {
    GenerationError,
    type GatheringResponseInput,
    type GenerationRequest,
} from "./protocol.js";

it("reads long responses whole and checks originals for choices missed during extraction", async () => {
    // Each response fits the 5,000-code-point limit; together they exceed one 48 KB batch.
    const background = "🚍".repeat(4500);
    const proposals = [
        "Fund rural bus routes first.",
        "Reserve one seat per route for wheelchair users.",
        "Run buses past midnight.",
    ];
    const responses: GatheringResponseInput[] = proposals.map(
        (proposal, ref) => ({
            ref,
            fields: [
                { label: "Background", value: background },
                { label: "Proposal", value: proposal },
            ],
        }),
    );
    const extracted: GatheringResponseInput[] = [];
    const checked: number[] = [];
    const omissions: number[][] = [];
    const compared: string[][] = [];
    function reply(request: GenerationRequest): unknown {
        switch (request.stage) {
            case "extract":
                extracted.push(...request.responses);
                return request.responses.map(({ ref, fields }) => ({
                    ref,
                    findings:
                        ref === 2
                            ? []
                            : [
                                  {
                                      field: fields.length - 1,
                                      quote: proposals[ref],
                                      choice: proposals[ref],
                                  },
                              ],
                }));
            case "write":
                if (
                    request.evidence.length > 1 &&
                    request.evidence.some((row) => "findings" in row)
                )
                    throw new GenerationError("too_large");
                compared.push(
                    request.evidence.flatMap((row) =>
                        "text" in row ? [row.text] : [],
                    ),
                );
                return request.evidence.flatMap((row) =>
                    "text" in row
                        ? [row]
                        : row.findings.map((finding) => ({
                              text: finding.choice,
                              refs: [row.ref],
                          })),
                );
            case "omissions":
                if (request.responses.length > 1)
                    throw new GenerationError("too_large");
                omissions.push(request.responses.map((row) => row.ref));
                return request.responses[0].ref === 2
                    ? [{ text: proposals[2], refs: [2] }]
                    : [];
            case "check":
                checked.push(...request.responses.map((row) => row.ref));
                return request.candidates.map((_, index) => ({
                    index,
                    support: "supported",
                    judgments: "one",
                }));
        }
    }
    const result = await generateSeedSuggestions({
        responseCount: responses.length,
        manual: [],
        read: (refs) => Promise.resolve(refs.map((ref) => responses[ref])),
        generate: (request) => Promise.resolve(reply(request)),
        checkpoints: new Map(),
        checkpoint: vi.fn().mockResolvedValue(undefined),
    });
    expect(extracted).toEqual(responses);
    expect(compared).toContainEqual(proposals.slice(0, 2));
    expect(omissions).toEqual([[0], [1], [2]]);
    expect(checked).toEqual([0, 1, 2]);
    expect(result).toEqual({ texts: proposals, omittedCandidates: 0 });
});
