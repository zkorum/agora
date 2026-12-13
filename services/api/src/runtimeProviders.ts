import type { GoogleLanguageDetector } from "./service/languageDetection.js";

// Inject only at provider boundaries. The normal verifier still checks action,
// hostname and token, and the normal language policy decides when to fall back.
export const localSiteverify: typeof fetch = (_url, init) => {
    const action =
        init?.body instanceof URLSearchParams
            ? init.body.get("response")
            : undefined;
    return Promise.resolve(
        Response.json({
            success: Boolean(action),
            hostname: "127.0.0.1",
            action,
        }),
    );
};
export const simulatedGoogleDetector: GoogleLanguageDetector = () => {
    if (process.env.AGORA_SIMULATION_DETECTION === "error")
        return Promise.reject(new Error("Simulated language detection outage"));
    return Promise.resolve({ languageCode: "en", confidence: 0.99 });
};

export {
    deliverLocalCode,
    isWorkshopDestination,
    localEmailCode,
    localPhoneCode,
} from "./localDelivery.js";
export { createSimulatedSeedSuggestionSource } from "./service/simulatedSeedSuggestion.js";
export {
    createSimulatedProvider,
    simulationScenario,
} from "./gathering-to-polis-worker/simulator.js";
export { createConversationEmailExampleBranding } from "./service/conversationEmailUpdateDevFixtures.js";
export {
    CONVERSATION_EMAIL_UPDATE_SIMULATOR_TOPIC_ARN,
    conversationEmailUpdateSimulatorRateLimitKey,
    createConversationEmailUpdateSnsSimulator,
} from "./service/conversationEmailUpdateSnsSimulator.js";
