import type { Snippet } from "svelte";

export type ProjectSettingsTarget =
  | "name"
  | "description"
  | "credits"
  | "banner"
  | "participation"
  | "contact"
  | "survey";

export type ProjectSettingsLink = Snippet<
  [target: ProjectSettingsTarget, field: string]
>;

export function projectSettingsHash(target: ProjectSettingsTarget) {
  return `#project-${target}`;
}
