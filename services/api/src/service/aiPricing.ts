import type { TokenUsage } from "@aws-sdk/client-bedrock-runtime";

// AWS AmazonBedrock us-east-1 on-demand standard price list, Dec 2026.
// USD per million tokens is numerically micro-USD per token. Sum before rounding.
const mistral = { input: 0.5, output: 1.5, cacheRead: 0.5, cacheWrite: 0.5 };
const nova = { input: 0.035, output: 0.14, cacheRead: 0.00875, cacheWrite: 0 };
export type AiPrice = typeof mistral;

export function aiPrice({
    model,
    region,
    simulated,
}: {
    model: string;
    region: string;
    simulated: boolean;
}): AiPrice | undefined {
    if (region !== "us-east-1" && !simulated) return;
    if (model === "amazon.nova-micro-v1:0") return nova;
    if (model === "mistral.mistral-large-3-675b-instruct" || simulated)
        return mistral;
}

export function usageMicros({
    price,
    usage,
}: {
    price: AiPrice;
    usage: TokenUsage;
}) {
    if (usage.inputTokens === undefined || usage.outputTokens === undefined)
        return;
    return costMicros({
        price,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        cacheRead: usage.cacheReadInputTokens,
        cacheWrite: usage.cacheWriteInputTokens,
    });
}

function costMicros({
    price,
    inputTokens,
    outputTokens,
    cacheRead = 0,
    cacheWrite = 0,
}: {
    price: AiPrice;
    inputTokens: number;
    outputTokens: number;
    cacheRead?: number;
    cacheWrite?: number;
}) {
    // Keep all five decimal places of the rate card in integer arithmetic.
    // Otherwise 200 Nova input tokens round up from 7.000000000000001 to 8.
    const scale = 100_000;
    const amount =
        inputTokens * Math.round(price.input * scale) +
        outputTokens * Math.round(price.output * scale) +
        cacheRead * Math.round(price.cacheRead * scale) +
        cacheWrite * Math.round(price.cacheWrite * scale);
    return Math.ceil(amount / scale);
}

// Mistral Large 3 doesn't support CountTokens. Reserve conservative UTF-8
// input + framing and the full output cap for the *next* dispatch only.
export function dispatchMicros({
    price,
    bytes,
    maxTokens,
}: {
    price: AiPrice;
    bytes: number;
    maxTokens: number;
}) {
    return costMicros({
        price,
        inputTokens: bytes + 256,
        outputTokens: maxTokens,
    });
}
