import type { TokenUsage } from "@aws-sdk/client-bedrock-runtime";

export const amazonErgo = { model: "us.amazon.ergo-1.0", region: "us-east-1" };
export const mistralLarge3 = {
    model: "mistral.mistral-large-3-675b-instruct",
    region: "us-east-1",
};
export const qwen3 = { model: "qwen.qwen3-32b-v1:0", region: "eu-west-1" };

// AWS AmazonBedrock regional on-demand standard price lists, Dec 2026.
// USD per million tokens is numerically micro-USD per token. Sum before rounding.
const mistral = { input: 0.5, output: 1.5, cacheRead: 0.5, cacheWrite: 0.5 };
const qwen = { input: 0.18, output: 0.7, cacheRead: 0.18, cacheWrite: 0.18 };
const nova = { input: 0.035, output: 0.14, cacheRead: 0.00875, cacheWrite: 0 };
export type AiPrice = typeof mistral;

const prices = [
    {
        ...amazonErgo,
        price: { input: 1.1, output: 3.3, cacheRead: 0.033, cacheWrite: 1.375 },
    },
    { ...mistralLarge3, price: mistral },
    { ...qwen3, price: qwen },
    { model: "amazon.nova-micro-v1:0", region: "us-east-1", price: nova },
];

export function aiPrice({
    model,
    region,
    simulated,
}: {
    model: string;
    region: string;
    simulated: boolean;
}): AiPrice | undefined {
    const entry = prices.find(
        (row) => row.model === model && (simulated || row.region === region),
    );
    return entry?.price ?? (simulated ? mistral : undefined);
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
