import "dotenv/config";
import { z } from "zod";

// This module replaces runtimeProviders in the built service. A changed
// NODE_ENV must never turn a release artifact into a development server.
if (
    process.env.NODE_ENV !== "production" ||
    process.env.MODE === "test" ||
    process.env.AGORA_OTP_INBOX !== undefined ||
    process.env.AGORA_SIMULATION_ID !== undefined ||
    process.env.AGORA_SIMULATION_DETECTION !== undefined ||
    process.env.AGORA_DEV_MODE === "true" ||
    process.env.TEST_CODE !== undefined ||
    process.env.SPECIALLY_AUTHORIZED_EMAILS !== undefined ||
    process.env.SPECIALLY_AUTHORIZED_PHONES !== undefined ||
    process.env.AI_SUGGESTIONS_SOURCE === "simulated" ||
    process.env.GATHERING_TO_POLIS_PROVIDER === "simulated" ||
    process.env.GATHERING_TO_POLIS_SCENARIO !== undefined ||
    process.env.MANAGED_MEDIA_MODE === "simulated" ||
    process.env.CONVERSATION_EMAIL_UPDATE_SNS_SIMULATOR_ENABLED === "true" ||
    process.env.ORGANIZATION_INVITATION_EMAIL_MODE === "mock"
) {
    throw new Error("Release API requires production configuration");
}

function unavailable(): never {
    throw new Error("Development provider unavailable in release");
}

export function localEmailCode() {
    return undefined;
}
export const deliverLocalCode = unavailable;
export const isWorkshopDestination = unavailable;
export const localSiteverify = unavailable;
export const simulatedGoogleDetector = unavailable;
export const localPhoneCode = unavailable;
export const simulationScenario = z.never();
export const createSimulatedProvider = unavailable;
export const createSimulatedSeedSuggestionSource = unavailable;
export const createConversationEmailExampleBranding = unavailable;
export const CONVERSATION_EMAIL_UPDATE_SIMULATOR_TOPIC_ARN = undefined;
export const conversationEmailUpdateSimulatorRateLimitKey = unavailable;
export const createConversationEmailUpdateSnsSimulator = unavailable;
