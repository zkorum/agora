import { z } from "zod";

import { phoneAuthModeSchema } from "../shared/types/phone-auth";

/**
 * Environment variable validation using zod.
 *
 * This is the SINGLE SOURCE OF TRUTH for environment variable definitions.
 * TypeScript types in src/env.d.ts are automatically derived from this schema.
 *
 * Environment file structure:
 * - .env.dev: Development configuration (loaded by `pnpm dev`)
 * - .env.staging: Staging configuration (includes VITE_STAGING=true)
 * - .env.production: Production configuration (includes VITE_STAGING=false)
 *
 * Build process:
 * - Dev/build scripts use env-cmd to load the appropriate env file
 * - This ensures all variables (including VITE_STAGING) are available when quasar.config.ts runs
 */

export const envSchema = z.object({
  // Required environment variables
  NODE_ENV: z.string(), // Node environment: "development" | "production"
  VITE_API_BASE_URL: z.string(), // Backend API endpoint (e.g., "http://localhost:8084")
  VITE_BACK_DID: z.string(), // Backend DID, must match backend config (e.g., "did:web:localhost%3A8084")
  // Note: We use z.enum instead of transform because process.env contains raw strings at runtime.
  // The processEnv object reads build-time process.env values, so transforms don't run at runtime.
  // Compare with string "true"/"false" when using this value.
  VITE_IS_ORG_IMPORT_ONLY: z.enum(["true", "false"]), // If "true", personal users cannot import conversations

  // Optional environment variables
  VUE_ROUTER_MODE: z.enum(["hash", "history", "abstract"]).optional(), // Vue router mode
  VUE_ROUTER_BASE: z.string().optional(), // Base path for router
  VITE_STAGING: z.enum(["true", "false"]).optional(),
  VITE_MANAGEMENT_ORIGIN: z
    .url({ protocol: /^https?$/, abort: true })
    .refine((value) => {
      const url = new URL(value);
      return (
        value === url.origin &&
        (url.protocol === "https:" ||
          ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
      );
    }, "Use a bare HTTPS origin, or HTTP on loopback for development")
    .optional(),
  VITE_DEV_AUTHORIZED_PHONES: z.string().optional(), // Comma-separated list of phone numbers for dev/staging testing (must match backend). Must not be set in production (safety check enforced)
  VITE_DEV_AUTHORIZED_EMAILS: z.string().optional(), // Comma-separated list of emails for dev/staging testing (must match backend). Must not be set in production (safety check enforced)
  VITE_PHONE_AUTH_MODE: phoneAuthModeSchema.optional(), // Frontend presentation only; PHONE_AUTH_MODE on the API is authoritative
  VITE_TURNSTILE_SITE_KEY: z.string().min(1).optional(), // Shared public widget key; never put the API secret here
  VITE_PHONE_TURNSTILE_SITE_KEY: z.never().optional(),
  VITE_DISCORD_LINK: z.string().optional(), // Discord invite link for support
  // Note: We use z.enum instead of transform because process.env contains raw strings at runtime.
  // The processEnv object reads build-time process.env values, so transforms don't run at runtime.
  // Compare with string "true"/"false" when using this value.
  // DO NOT use .default() here - it only applies during Zod parsing, but processEnv is a
  // direct read from process.env without runtime parsing. Code using this variable
  // must use !== "false" checks to treat undefined as enabled by default.
  VITE_EXPORT_CONVOS_ENABLED: z.enum(["true", "false"]).optional(), // Enable/disable conversation export feature (must match backend)
  VITE_FEATURED_CONVERSATION_SLUG: z.string().optional(), // Slug of a conversation to feature in a banner on the home page (empty or unset = no banner)
  VITE_IS_MAXDIFF_GITHUB_ORG_ONLY: z.enum(["true", "false"]).optional(), // If "true", personal users cannot use the GitHub connector (must match backend)
  VITE_MAXDIFF_GITHUB_ALLOWED_ORGS: z.string().optional(), // Comma-separated org names allowed to use GitHub connector when posting as org
  VITE_MAXDIFF_GITHUB_ALLOWED_USERS: z.string().optional(), // Comma-separated user IDs allowed to use GitHub connector when posting as user
  VITE_IMPORT_ALLOWED_ORGS: z.string().optional(), // Comma-separated org names allowed to import conversations when posting as org (empty = all orgs allowed)
  VITE_IMPORT_ALLOWED_USERS: z.string().optional(), // Comma-separated user IDs allowed to import conversations when posting as user (empty = all users allowed)
  // Shows the "AI Suggestions" button on the "Add Seed Statements" page. Off unless "true".
  // Who may actually use it (organizations, users) is decided by the API alone.
  VITE_AI_SUGGESTIONS_ENABLED: z.enum(["true", "false"]).optional(),
});

export type ProcessEnv = z.infer<typeof envSchema>;

/**
 * Validates environment variables using zod schema and additional safety checks.
 * Throws an error if validation fails.
 *
 * @param env - The environment object to validate (e.g., process.env or result from loadEnv)
 */
function validateEnvSchema(
  env: Record<string, string | undefined>
): ProcessEnv {
  const result = envSchema.parse(env);

  if (result.NODE_ENV === "production" && result.VITE_STAGING === undefined) {
    throw new Error(
      "VITE_STAGING must be set to 'true' or 'false' in production"
    );
  }

  if (
    result.NODE_ENV === "production" &&
    result.VITE_STAGING === "false" &&
    result.VITE_MANAGEMENT_ORIGIN?.startsWith("http:")
  ) {
    throw new Error("VITE_MANAGEMENT_ORIGIN must use HTTPS in production");
  }

  if (
    result.NODE_ENV === "production" &&
    result.VITE_STAGING !== "true" &&
    result.VITE_DEV_AUTHORIZED_PHONES !== undefined
  ) {
    throw new Error(
      "VITE_DEV_AUTHORIZED_PHONES must not be set in production environment"
    );
  }

  if (
    result.NODE_ENV === "production" &&
    result.VITE_STAGING !== "true" &&
    result.VITE_DEV_AUTHORIZED_EMAILS !== undefined
  ) {
    throw new Error(
      "VITE_DEV_AUTHORIZED_EMAILS must not be set in production environment"
    );
  }

  if (
    result.NODE_ENV === "production" &&
    result.VITE_STAGING !== "true" &&
    [
      "1x00000000000000000000AA",
      "2x00000000000000000000AB",
      "1x00000000000000000000BB",
      "2x00000000000000000000BB",
      "3x00000000000000000000FF",
    ].includes(result.VITE_TURNSTILE_SITE_KEY ?? "")
  ) {
    throw new Error("Turnstile test site keys must not be used in production");
  }

  if (
    result.NODE_ENV === "production" &&
    result.VITE_STAGING !== "true" &&
    result.VITE_AI_SUGGESTIONS_ENABLED === "true" &&
    result.VITE_TURNSTILE_SITE_KEY === undefined
  ) {
    throw new Error(
      "Production AI suggestions require VITE_TURNSTILE_SITE_KEY"
    );
  }

  return result;
}

/**
 * Validates environment variables with logging.
 * Used by the Vite plugin in quasar.config.ts for build-time validation.
 */
export function validateEnv(
  env: Record<string, string | undefined>
): ProcessEnv {
  try {
    const result = validateEnvSchema(env);
    console.log("[ProcessEnv] Environment variables validated successfully");
    return result;
  } catch (error) {
    console.error("[ProcessEnv] Validation failed");
    throw error;
  }
}

/**
 * Typed access to environment variables.
 *
 * Validation happens at:
 * 1. Build time: Vite plugin validates process.env and fails build if invalid
 * 2. Runtime: This provides typed access to process.env values injected by Quasar/Vite
 *
 * This ensures both compile-time safety and runtime availability.
 *
 * Keep this as explicit process.env.KEY reads. Quasar/Vite replaces those static
 * expressions at build time from build.env. Do not use import.meta.env here:
 * Vite's automatic env loading uses mode "production" for builds by default,
 * which can make .env.production values leak into staging bundles.
 */
declare const process: {
  env: ProcessEnv;
};

export const processEnv = {
  NODE_ENV: process.env.NODE_ENV,
  VITE_API_BASE_URL: process.env.VITE_API_BASE_URL,
  VITE_BACK_DID: process.env.VITE_BACK_DID,
  VITE_IS_ORG_IMPORT_ONLY: process.env.VITE_IS_ORG_IMPORT_ONLY,
  VUE_ROUTER_MODE: process.env.VUE_ROUTER_MODE,
  VUE_ROUTER_BASE: process.env.VUE_ROUTER_BASE,
  VITE_STAGING: process.env.VITE_STAGING,
  VITE_MANAGEMENT_ORIGIN: process.env.VITE_MANAGEMENT_ORIGIN,
  VITE_DEV_AUTHORIZED_PHONES: process.env.VITE_DEV_AUTHORIZED_PHONES,
  VITE_DEV_AUTHORIZED_EMAILS: process.env.VITE_DEV_AUTHORIZED_EMAILS,
  VITE_PHONE_AUTH_MODE: process.env.VITE_PHONE_AUTH_MODE,
  VITE_TURNSTILE_SITE_KEY: process.env.VITE_TURNSTILE_SITE_KEY,
  VITE_DISCORD_LINK: process.env.VITE_DISCORD_LINK,
  VITE_EXPORT_CONVOS_ENABLED: process.env.VITE_EXPORT_CONVOS_ENABLED,
  VITE_FEATURED_CONVERSATION_SLUG: process.env.VITE_FEATURED_CONVERSATION_SLUG,
  VITE_IS_MAXDIFF_GITHUB_ORG_ONLY: process.env.VITE_IS_MAXDIFF_GITHUB_ORG_ONLY,
  VITE_MAXDIFF_GITHUB_ALLOWED_ORGS:
    process.env.VITE_MAXDIFF_GITHUB_ALLOWED_ORGS,
  VITE_MAXDIFF_GITHUB_ALLOWED_USERS:
    process.env.VITE_MAXDIFF_GITHUB_ALLOWED_USERS,
  VITE_IMPORT_ALLOWED_ORGS: process.env.VITE_IMPORT_ALLOWED_ORGS,
  VITE_IMPORT_ALLOWED_USERS: process.env.VITE_IMPORT_ALLOWED_USERS,
  VITE_AI_SUGGESTIONS_ENABLED: process.env.VITE_AI_SUGGESTIONS_ENABLED,
} satisfies ProcessEnv;
