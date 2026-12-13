import type { PageLoad } from "./$types.js";

export const load: PageLoad = async ({ parent }) => {
  const { project } = await parent();
  return { initial: project ?? { kind: "client-navigation" as const } };
};
