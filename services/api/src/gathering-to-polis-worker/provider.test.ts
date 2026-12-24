import {
    BedrockRuntimeClient,
    type ConverseCommand,
    type ConverseCommandOutput,
} from "@aws-sdk/client-bedrock-runtime";
import { afterEach, expect, it, vi } from "vitest";
import { createBedrockProvider } from "./provider.js";
import type { ModelTurn } from "./protocol.js";
import { tokenReservation } from "./converseInput.js";
import { amazonErgo, aiPrice, usageMicros } from "../service/aiPricing.js";

afterEach(() => vi.restoreAllMocks());

const converseClient: {
    send(
        command: ConverseCommand,
    ): Promise<Pick<ConverseCommandOutput, "output" | "stopReason" | "usage">>;
} = BedrockRuntimeClient.prototype;
const regions = { writer: "us-east-1", checker: "eu-west-1" };
const context: ModelTurn["context"] = {
    protocol: 1,
    provider: "bedrock",
    model: "mistral.mistral-large-3-675b-instruct",
    checkModel: "qwen.qwen3-32b-v1:0",
    language: "en",
    sourceTitle: "Retrofits",
    sourceBody: null,
};

it.each(["json", ""])(
    "reads fenced extraction results with language tag '%s'",
    async (tag) => {
        const responses = [
            'Fund buses ["weekends",]',
            "Add bike lanes",
            "Repair roads",
        ].map((value, ref) => ({
            ref,
            fields: [{ label: "Proposal", value }],
        }));
        const extraction = responses.map(({ ref, fields }) => ({
            ref,
            findings: [
                { field: 0, quote: fields[0].value, choice: fields[0].value },
            ],
        }));
        const reply = (
            body: string,
        ): Pick<ConverseCommandOutput, "output" | "stopReason" | "usage"> => ({
            stopReason: "end_turn",
            usage: undefined,
            output: {
                message: {
                    role: "assistant",
                    content: [{ text: "```" + tag + "\n" + body + "\n```" }],
                },
            },
        });
        const wrapped = reply(JSON.stringify(extraction));
        wrapped.output?.message?.content?.unshift({
            text: "Here are the findings:\n",
        });
        wrapped.output?.message?.content?.push({ text: "\nEnd of results." });
        const send = vi
            .spyOn(converseClient, "send")
            .mockResolvedValueOnce(wrapped);
        const provider = createBedrockProvider({ regions });
        const turn: ModelTurn = {
            context,
            request: { stage: "extract", responses },
            attempt: 1,
            signal: new AbortController().signal,
            read: vi.fn(),
            reserve: vi.fn().mockResolvedValue(undefined),
        };
        try {
            await expect(provider.generate(turn)).resolves.toEqual(extraction);
            const trailing = JSON.stringify(extraction).replace(/}\]$/, ",},]");
            send.mockResolvedValueOnce(reply(trailing));
            await expect(provider.generate(turn)).resolves.toEqual(extraction);
            for (const invalid of [
                "[]\n[]",
                '{"unrelated":[]}',
                "[broken]",
                "[,]",
                "[{},,]",
                '"[]"',
            ]) {
                send.mockResolvedValueOnce(reply(invalid));
                await expect(provider.generate(turn)).rejects.toMatchObject({
                    reason: "invalid",
                    detail: "json",
                });
            }
        } finally {
            provider.close();
        }
    },
);

it("routes queued Qwen checks to Ireland after the switch to US inference", async () => {
    const verdict = [{ index: 0, support: "contradicted", judgments: "one" }];
    const send = vi
        .spyOn(converseClient, "send")
        .mockResolvedValueOnce({
            stopReason: "end_turn",
            usage: undefined,
            output: {
                message: { role: "assistant", content: [{ text: "[]" }] },
            },
        })
        .mockResolvedValueOnce({
            stopReason: "end_turn",
            usage: undefined,
            output: {
                message: {
                    role: "assistant",
                    content: [
                        { reasoningContent: { reasoningText: { text: "[]" } } },
                        {
                            text:
                                "```json\n" + JSON.stringify(verdict) + "\n```",
                        },
                    ],
                },
            },
        });
    const provider = createBedrockProvider({
        regions: { writer: "us-east-1", checker: "us-east-1" },
    });
    const turn = {
        context,
        attempt: 1,
        signal: new AbortController().signal,
        read: vi.fn(),
        reserve: vi.fn().mockResolvedValue(undefined),
    };
    const responses = [
        { ref: 0, fields: [{ label: "Policy", value: "Insulate first." }] },
    ];
    try {
        await provider.generate({
            ...turn,
            request: { stage: "extract", responses },
        });
        const result = await provider.generate({
            ...turn,
            request: {
                stage: "check",
                responses,
                candidates: [{ text: "Never insulate.", refs: [0] }],
            },
        });
        expect(result).toEqual(verdict);
        const destinations = await Promise.all(
            send.mock.contexts.map(async (client, i) => {
                if (!(client instanceof BedrockRuntimeClient))
                    throw new Error("Missing client");
                return [
                    send.mock.calls[i][0].input.modelId,
                    await client.config.region(),
                ];
            }),
        );
        expect(destinations).toEqual([
            [context.model, "us-east-1"],
            [context.checkModel, "eu-west-1"],
        ]);
    } finally {
        provider.close();
    }
});

it("reads only the final Ergo output and accounts for the full US inference profile", async () => {
    const send = vi.spyOn(converseClient, "send").mockResolvedValue({
        stopReason: "end_turn",
        usage: undefined,
        output: {
            message: {
                role: "assistant",
                content: [
                    {
                        reasoningContent: {
                            reasoningText: { text: "private reasoning [1]" },
                        },
                    },
                    { text: "[]" },
                ],
            },
        },
    });
    const provider = createBedrockProvider({
        regions: { writer: amazonErgo.region, checker: amazonErgo.region },
    });
    const turn = {
        context: {
            ...context,
            model: amazonErgo.model,
            checkModel: amazonErgo.model,
        },
        attempt: 1,
        signal: new AbortController().signal,
        read: vi.fn(),
        reserve: vi.fn().mockResolvedValue(undefined),
    };
    try {
        await expect(
            provider.generate({
                ...turn,
                request: { stage: "extract", responses: [] },
            }),
        ).resolves.toEqual([]);
        await expect(
            provider.generate({
                ...turn,
                request: { stage: "check", responses: [], candidates: [] },
            }),
        ).resolves.toEqual([]);
        for (const [command] of send.mock.calls) {
            expect(command.input.modelId).toBe("us.amazon.ergo-1.0");
            expect(command.input.outputConfig?.textFormat?.type).toBe(
                "json_schema",
            );
            expect(command.input.inferenceConfig).toEqual({ maxTokens: 8192 });
        }
        const price = aiPrice({ ...amazonErgo, simulated: false });
        if (!price) throw new Error("Missing Ergo price");
        expect(
            usageMicros({
                price,
                usage: {
                    inputTokens: 1000,
                    outputTokens: 1000,
                    totalTokens: 2000,
                },
            }),
        ).toBe(4400);
    } finally {
        provider.close();
    }
});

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
        const provider = createBedrockProvider({ regions });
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
        const provider = createBedrockProvider({ regions });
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
