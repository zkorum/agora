import type { Snippet } from "svelte";

export type ProjectSettingsTarget =
  | "name"
  | "description"
  | "ownership"
  | "credits"
  | "banner"
  | "participation"
  | "contact"
  | "survey";

export type ProjectSettingsLink = Snippet<
  [target: ProjectSettingsTarget, field: string, content?: string | Snippet]
>;

export function projectSettingsHash(target: ProjectSettingsTarget) {
  return `#project-${target}`;
}
