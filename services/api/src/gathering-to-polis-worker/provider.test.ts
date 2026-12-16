import {
    BedrockRuntimeClient,
    type ConverseCommand,
    type ConverseCommandOutput,
} from "@aws-sdk/client-bedrock-runtime";
import { afterEach, expect, it, vi } from "vitest";
import { createBedrockProvider } from "./provider.js";
import type { ModelTurn } from "./protocol.js";
import { tokenReservation } from "./converseInput.js";

afterEach(() => vi.restoreAllMocks());

const converseClient: {
    send(
        command: ConverseCommand,
    ): Promise<Pick<ConverseCommandOutput, "output" | "stopReason" | "usage">>;
} = BedrockRuntimeClient.prototype;
const context: ModelTurn["context"] = {
    protocol: 1,
    provider: "bedrock",
    model: "writer",
    checkModel: "checker",
    language: "en",
    sourceTitle: "Retrofits",
    sourceBody: null,
};

it.each(["model_context_window_exceeded", "max_tokens"] as const)(
    "treats %s as a size failure before parsing partial output",
    async (stopReason) => {
        const usage = { inputTokens: 300, outputTokens: 20, totalTokens: 320 };
        const settle = vi.fn().mockResolvedValue(undefined);
        vi.spyOn(converseClient, "send").mockResolvedValue({
            stopReason,
            usage,
            output: {
                message: { role: "assistant", content: [{ text: "[" }] },
            },
        });
        const provider = createBedrockProvider({ region: "us-east-1" });
        try {
            await expect(
                provider.generate({
                    context,
                    request: {
                        stage: "extract",
                        responses: [
                            {
                                ref: 0,
                                fields: [
                                    {
                                        label: "Policy",
                                        value: "Insulate first",
                                    },
                                ],
                            },
                        ],
                    },
                    attempt: 1,
                    signal: new AbortController().signal,
                    read: vi.fn(),
                    reserve: vi.fn().mockResolvedValue(settle),
                }),
            ).rejects.toMatchObject({ reason: "too_large" });
            expect(settle).toHaveBeenCalledExactlyOnceWith(usage);
        } finally {
            provider.close();
        }
    },
);

it.each([7, 8])(
    "limits rereads to evidence in the current writing call (requested ref %i)",
    async (ref) => {
        const send = vi
            .spyOn(converseClient, "send")
            .mockResolvedValueOnce({
                stopReason: "tool_use",
                usage: undefined,
                output: {
                    message: {
                        role: "assistant",
                        content: [
                            {
                                toolUse: {
                                    toolUseId: "first",
                                    name: "readGatheringResponses",
                                    input: { refs: [6] },
                                },
                            },
                            {
                                toolUse: {
                                    toolUseId: "reread",
                                    name: "readGatheringResponses",
                                    input: { refs: [ref, 6] },
                                },
                            },
                        ],
                    },
                },
            })
            .mockResolvedValueOnce({
                stopReason: "end_turn",
                usage: undefined,
                output: {
                    message: { role: "assistant", content: [{ text: "[]" }] },
                },
            });
        const provider = createBedrockProvider({ region: "us-east-1" });
        const responses = [
            {
                ref: 7,
                fields: [{ label: "Policy", value: "Insulate first" }],
            },
            {
                ref: 6,
                fields: [{ label: "Policy", value: "Subsidize retrofits" }],
            },
        ];
        const read = vi.fn<ModelTurn["read"]>().mockResolvedValue(responses);
        const reservations: number[] = [];
        const reserve = vi.fn<ModelTurn["reserve"]>((input) => {
            reservations.push(tokenReservation(input));
            return Promise.resolve(undefined);
        });
        try {
            const reply = provider.generate({
                context,
                request: {
                    stage: "write",
                    evidence: [
                        { ref: 6, findings: [] },
                        {
                            ref: 7,
                            findings: [
                                {
                                    field: 0,
                                    quote: "Insulate first",
                                    choice: "Insulate first",
                                },
                            ],
                        },
                    ],
                    manual: [],
                },
                attempt: 1,
                signal: new AbortController().signal,
                read,
                reserve,
            });
            if (ref === 7) {
                await expect(reply).resolves.toEqual([]);
                expect(read).toHaveBeenCalledExactlyOnceWith([6, 7]);
                const continuation =
                    send.mock.calls[1][0].input.messages?.at(-1);
                expect(continuation?.content).toEqual([
                    {
                        toolResult: {
                            toolUseId: "first",
                            content: [{ text: JSON.stringify([responses[1]]) }],
                        },
                    },
                    {
                        toolResult: {
                            toolUseId: "reread",
                            content: [{ text: JSON.stringify(responses) }],
                        },
                    },
                ]);
                expect(reserve).toHaveBeenCalledTimes(2);
                const [firstTurn, withReread] = reservations;
                expect(withReread).toBeGreaterThan(firstTurn);
            } else {
                await expect(reply).rejects.toMatchObject({
                    reason: "invalid",
                });
                expect(read).not.toHaveBeenCalled();
                expect(send).toHaveBeenCalledTimes(1);
            }
        } finally {
            provider.close();
        }
    },
);
