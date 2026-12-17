const configuredKey: unknown = import.meta.env.VITE_TURNSTILE_SITE_KEY;
export const turnstileSiteKey =
  typeof configuredKey === "string" && configuredKey.trim()
    ? configuredKey.trim()
    : undefined;
