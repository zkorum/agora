/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
export const PHONE_SMS_TURNSTILE_ACTION = "phone_sms";
export const SEED_SUGGESTIONS_TURNSTILE_ACTION = "ai_seed_suggestions";
export const TRANSLATION_TURNSTILE_ACTION = "content_translation";
export const MAPPING_GENERATION_TURNSTILE_ACTION = "gathering_to_mapping";
// No generation was admitted. Only this response can start a challenge.
export const TURNSTILE_CHALLENGE_REQUIRED = 428;

export type TurnstileAction =
    | typeof PHONE_SMS_TURNSTILE_ACTION
    | typeof SEED_SUGGESTIONS_TURNSTILE_ACTION
    | typeof MAPPING_GENERATION_TURNSTILE_ACTION
    | typeof TRANSLATION_TURNSTILE_ACTION;
