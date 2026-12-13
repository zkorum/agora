import "dotenv/config";

if (
    process.env.NODE_ENV !== "production" ||
    process.env.AGORA_DEV_MODE === "true" ||
    process.env.CONVERSATION_EMAIL_UPDATE_PROVIDER === "simulated" ||
    process.env.CONVERSATION_EMAIL_UPDATE_SIMULATOR_ENABLED === "true" ||
    process.env.CONVERSATION_EMAIL_UPDATE_SIMULATOR_MODE !== undefined ||
    process.env.CONVERSATION_EMAIL_UPDATE_SIMULATOR_RETRYABLE_FAILURES !==
        undefined
) {
    throw new Error("Release email worker requires production configuration");
}

export function createSimulatedConversationEmailProvider(): never {
    throw new Error("Development delivery unavailable in release");
}
