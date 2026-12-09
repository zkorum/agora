import type { LayoutLoad } from "./$types.js";

export const load: LayoutLoad = () => ({
  requiredIdentity: "workspace-account",
});
