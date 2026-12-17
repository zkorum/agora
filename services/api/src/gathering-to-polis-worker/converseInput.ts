import type {
    ConverseCommandInput,
    Message,
} from "@aws-sdk/client-bedrock-runtime";
import {
    GenerationError,
    inputBudgetBytes,
    prompts,
    type Context,
    type GenerationRequest,
} from "./protocol.js";

const maxOutputTokens = 4096;
export const rereadToolName = "readGatheringResponses";
const rereadTool = {
    toolSpec: {
        name: rereadToolName,
        description:
            "Return complete ordered fields for selected response refs",
        inputSchema: {
            json: {
                type: "object",
                properties: {
                    refs: {
                        type: "array",
                        items: { type: "integer" },
                        maxItems: 8,
                    },
                },
                required: ["refs"],
                additionalProperties: false,
            },
        },
    },
};

export function buildConverseInput({
    context,
    request,
}: {
    context: Context;
    request: GenerationRequest;
}) {
    const { sourceTitle, sourceBody, language } = context;
    const messages: Message[] = [
        {
            role: "user",
            content: [
                {
                    text: JSON.stringify({
                        context: {
                            sourceTitle,
                            sourceBody,
                        },
                        ...request,
                    }),
                },
            ],
        },
    ];
    return {
        modelId: request.stage === "check" ? context.checkModel : context.model,
        messages,
        system: [
            {
                text:
                    language &&
                    (request.stage === "write" || request.stage === "omissions")
                        ? `${prompts[request.stage]} Write the suggested statements in ${language}, regardless of the languages of the responses.`
                        : prompts[request.stage],
            },
        ],
        inferenceConfig: { maxTokens: maxOutputTokens, temperature: 0 },
        ...(request.stage === "write" && {
            toolConfig: { tools: [rereadTool] },
        }),
    } satisfies ConverseCommandInput;
}

export type GenerationModelInput = ReturnType<typeof buildConverseInput>;

/** Measure the complete envelope, including tools and reread history, once. */
export function measureTurn(input: GenerationModelInput) {
    const inputBytes = Buffer.byteLength(JSON.stringify(input));
    if (inputBytes > inputBudgetBytes * 2)
        throw new GenerationError("too_large");
    return {
        inputBytes,
        tokens: inputBytes + 256 + input.inferenceConfig.maxTokens,
    };
}

/** Historical diagnostic, never a Bedrock charge. */
export function tokenReservation(input: GenerationModelInput) {
    return measureTurn(input).tokens;
}
