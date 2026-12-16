/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
export const gatheringToPolisGenerationStates = [
    "queued",
    "running",
    "ready",
    "failed",
    "needs_refresh",
] as const;
export const gatheringToPolisGenerationProviders = ["bedrock", "simulated"] as const;
export const gatheringToPolisGenerationFailures = [
    "provider_unavailable",
    "invalid_output",
    "input_too_large",
    "budget_exhausted",
    "allowance_exceeded",
    "platform_limit",
    "provider_configuration",
    "selection_unavailable",
] as const;
