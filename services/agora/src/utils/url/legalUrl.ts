import { parseSupportedDisplayLanguageOrUndefined } from "src/shared/languages";
import { processEnv } from "src/utils/processEnv";

export type LegalPath =
  | "/legal"
  | "/legal/privacy"
  | "/legal/terms"
  | "/legal/guidelines";

export function legalUrl({
  path,
  locale,
}: {
  path: LegalPath;
  locale: string;
}) {
  const language = parseSupportedDisplayLanguageOrUndefined(locale);
  const prefix =
    language && language !== "en" ? `/${language.toLowerCase()}` : "";
  const origin = import.meta.env.DEV
    ? (processEnv.VITE_MANAGEMENT_ORIGIN ?? "http://localhost:5173")
    : "";
  return `${origin}${prefix}${path}`;
}
