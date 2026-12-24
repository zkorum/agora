import {
    BedrockRuntimeClient,
    BedrockRuntimeServiceException,
    ConverseCommand,
    type Message,
} from "@aws-sdk/client-bedrock-runtime";
import { z } from "zod";
import { meteredConverse } from "../service/aiBudget.js";
import {
    GenerationError,
    InvalidGenerationOutput,
    parseModelOutput,
    generationRole,
    generationRegions,
    type GenerationProvider,
    type GenerationRegions,
    type ModelTurn,
} from "./protocol.js";
import { buildConverseInput, rereadToolName } from "./converseInput.js";

function parseModelArray(text: string): unknown {
    const array = /^[^{}"[\]]*(\[.*\])[^{}"[\]]*$/su.exec(text);
    if (!array) throw new InvalidGenerationOutput("json");
    const json = array[1].replace(
        /("(?:[^"\\]|\\.)*"|[}\]\d])(?:\s*,\s*(?=[}\]]))?/gu,
        "$1",
    );
    try {
        return JSON.parse(json);
    } catch {
        throw new InvalidGenerationOutput("json");
    }
}

const rereads = z
    .array(
        z.object({
            name: z.literal(rereadToolName),
            toolUseId: z.string().min(1),
            input: z.strictObject({
                refs: z.array(z.number().int().nonnegative()).min(1).max(8),
            }),
        }),
    )
    .min(1)
    .max(2);

async function readToolResults({
    message,
    allowedRefs,
    read,
}: {
    message: Message;
    allowedRefs: ReadonlySet<number>;
    read: ModelTurn["read"];
}) {
    const calls = parseModelOutput({
        schema: rereads,
        value: message.content?.flatMap((block) =>
            block.toolUse ? [block.toolUse] : [],
        ),
    });
    const refs = [...new Set(calls.flatMap((call) => call.input.refs))];
    if (
        new Set(calls.map((call) => call.toolUseId)).size !== calls.length ||
        refs.some((ref) => !allowedRefs.has(ref))
    )
        throw new InvalidGenerationOutput("tool_request");
    const responses = await read(refs);
    const byRef = new Map(responses.map((row) => [row.ref, row]));
    return calls.map(({ toolUseId, input }) => {
        const selected = input.refs.map((ref) => {
            const response = byRef.get(ref);
            if (!response) throw new GenerationError("needs_refresh");
            return response;
        });
        return {
            toolResult: {
                toolUseId,
                content: [{ text: JSON.stringify(selected) }],
            },
        };
    });
}
export interface BedrockUsage {
    model: string;
    region: string;
    inputTokens: number | undefined;
    outputTokens: number | undefined;
}
export function createBedrockProvider({
    regions,
    onFailure,
    onUsage,
}: {
    regions: GenerationRegions;
    onFailure?: (error: unknown) => void;
    onUsage?: (usage: BedrockUsage) => void;
}) {
    const clients = new Map<string, BedrockRuntimeClient>();
    function client(region: string) {
        const existing = clients.get(region);
        if (existing) return existing;
        const created = new BedrockRuntimeClient({ region, maxAttempts: 1 });
        clients.set(region, created);
        return created;
    }
    const generate: GenerationProvider = async ({
        context,
        request,
        signal,
        reserve,
        read,
    }) => {
        const input = buildConverseInput({ context, request });
        const role = generationRole(request.stage);
        const region = generationRegions({ context, configured: regions })[
            role
        ];
        const allowedRefs =
            request.stage === "write"
                ? new Set(
                      request.evidence.flatMap((row) =>
                          "ref" in row ? [row.ref] : row.refs,
                      ),
                  )
                : undefined;
        for (let turn = 1; ; turn++) {
            const command = new ConverseCommand(input);
            const settle = await reserve(input);
            const output = await meteredConverse({
                region,
                purpose: "mapping_generation",
                client: client(region),
                command,
                settle,
                signal: AbortSignal.any([signal, AbortSignal.timeout(45_000)]),
                mapSendError(error) {
                    signal.throwIfAborted();
                    onFailure?.(error);
                    return new GenerationError(
                        error instanceof BedrockRuntimeServiceException &&
                            [400, 403, 404].includes(
                                error.$metadata.httpStatusCode ?? 0,
                            )
                            ? "configuration"
                            : "transient",
                    );
                },
            });
            onUsage?.({
                model: input.modelId,
                region,
                inputTokens: output.usage?.inputTokens,
                outputTokens: output.usage?.outputTokens,
            });
            const message = output.output?.message;
            if (
                output.stopReason === "max_tokens" ||
                output.stopReason === "model_context_window_exceeded"
            )
                throw new GenerationError("too_large");
            if (!message) throw new InvalidGenerationOutput("message");
            if (output.stopReason === "tool_use" && allowedRefs) {
                if (turn === 4)
                    throw new InvalidGenerationOutput("tool_request");
                const results = await readToolResults({
                    message,
                    allowedRefs,
                    read,
                });
                input.messages.push(message, {
                    role: "user",
                    content: results,
                });
                continue;
            }
            if (output.stopReason !== "end_turn")
                throw new InvalidGenerationOutput("stop_reason");
            const text =
                message.content
                    ?.map((block) => {
                        if (block.reasoningContent) return "";
                        if (block.text === undefined)
                            throw new InvalidGenerationOutput("content_block");
                        return block.text;
                    })
                    .join("")
                    .trim() ?? "";
            return parseModelArray(text);
        }
    };
    return {
        generate,
        regions,
        async checkCredentials() {
            await client(regions.writer).config.credentials();
        },
        close: () => {
            for (const instance of clients.values()) instance.destroy();
            clients.clear();
        },
    };
}
