export const prioritizationMethods = ["pairwise", "bws", "qv"] as const;
export type PrioritizationMethod = (typeof prioritizationMethods)[number];
