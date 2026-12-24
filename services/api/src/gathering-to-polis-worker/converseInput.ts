import type {
    ConverseCommandInput,
    Message,
} from "@aws-sdk/client-bedrock-runtime";
import { z } from "zod";
import { amazonErgo, mistralLarge3, qwen3 } from "../service/aiPricing.js";
import {
    checks,
    extraction,
    GenerationError,
    inputBudgetBytes,
    prompts,
    shortlist,
    type Context,
    type GenerationRequest,
} from "./protocol.js";

function outputFormat({ name, schema }: { name: string; schema: z.ZodType }) {
    const shape = z.toJSONSchema(schema, {
        override({ jsonSchema }) {
            delete jsonSchema.minimum;
            delete jsonSchema.maximum;
            delete jsonSchema.minLength;
            delete jsonSchema.maxLength;
            delete jsonSchema.maxItems;
        },
    });
    delete shape.$schema;
    return {
        textFormat: {
            type: "json_schema",
            structure: { jsonSchema: { name, schema: JSON.stringify(shape) } },
        },
    } satisfies ConverseCommandInput["outputConfig"];
}

const statements = outputFormat({ name: "statements", schema: shortlist });
const formats = {
    extract: outputFormat({ name: "gathering_extraction", schema: extraction }),
    write: statements,
    omissions: statements,
    check: outputFormat({ name: "verdicts", schema: checks }),
};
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
    const modelId =
        request.stage === "check" ? context.checkModel : context.model;
    const payload =
        request.stage === "check"
            ? {
                  stage: request.stage,
                  candidates: request.candidates.map(
                      ({ text, refs }, index) => ({
                          index,
                          text,
                          sources: request.responses.filter((row) =>
                              refs.includes(row.ref),
                          ),
                      }),
                  ),
              }
            : request;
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
                        ...payload,
                    }),
                },
            ],
        },
    ];
    return {
        modelId,
        ...((modelId === amazonErgo.model ||
            modelId === mistralLarge3.model ||
            modelId === qwen3.model) && {
            outputConfig: formats[request.stage],
        }),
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
        inferenceConfig:
            modelId === amazonErgo.model
                ? { maxTokens: 8192 }
                : { maxTokens: 4096, temperature: 0 },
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
