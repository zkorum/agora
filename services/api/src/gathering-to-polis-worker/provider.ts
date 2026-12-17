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
    generationRole,
    type GenerationProvider,
    type GenerationRegions,
    type ModelTurn,
} from "./protocol.js";
import { buildConverseInput, rereadToolName } from "./converseInput.js";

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
    const calls = rereads.parse(
        message.content?.flatMap((block) =>
            block.toolUse ? [block.toolUse] : [],
        ),
    );
    const refs = [...new Set(calls.flatMap((call) => call.input.refs))];
    if (
        new Set(calls.map((call) => call.toolUseId)).size !== calls.length ||
        refs.some((ref) => !allowedRefs.has(ref))
    )
        throw new GenerationError("invalid");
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
    // Retries reserve budget durably; don't hide extra attempts inside the SDK.
    const client = (region: string) =>
        new BedrockRuntimeClient({ region, maxAttempts: 1 });
    const clients = {
        writer: client(regions.writer),
        checker: client(regions.checker),
    };
    const generate: GenerationProvider = async ({
        context,
        request,
        signal,
        reserve,
        read,
    }) => {
        const input = buildConverseInput({ context, request });
        const role = generationRole(request.stage);
        const region = regions[role];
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
                client: clients[role],
                command,
                settle,
                signal: AbortSignal.any([signal, AbortSignal.timeout(45_000)]),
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
            if (!message) throw new GenerationError("invalid");
            if (output.stopReason === "tool_use" && allowedRefs) {
                if (turn === 4) throw new GenerationError("invalid");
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
                throw new GenerationError("invalid");
            const text =
                message.content
                    ?.map((block) => {
                        if (role === "checker" && block.reasoningContent)
                            return "";
                        if (block.text === undefined)
                            throw new GenerationError("invalid");
                        return block.text;
                    })
                    .join("") ?? "";
            const fenced =
                role === "checker"
                    ? /^```json\s*([\s\S]*?)```$/i.exec(text.trim())
                    : undefined;
            const result: unknown = JSON.parse(fenced?.[1] ?? text);
            return result;
        }
    };
    const handleProviderErrors: GenerationProvider = async (turn) => {
        try {
            return await generate(turn);
        } catch (error) {
            if (!(error instanceof GenerationError) && !turn.signal.aborted)
                onFailure?.(error);
            if (
                error instanceof BedrockRuntimeServiceException &&
                [400, 403, 404].includes(error.$metadata.httpStatusCode ?? 0)
            )
                throw new GenerationError("configuration");
            throw error;
        }
    };
    return {
        generate: handleProviderErrors,
        regions,
        async checkCredentials() {
            await Promise.all([
                clients.writer.config.credentials(),
                clients.checker.config.credentials(),
            ]);
        },
        close: () => {
            clients.writer.destroy();
            clients.checker.destroy();
        },
    };
}
