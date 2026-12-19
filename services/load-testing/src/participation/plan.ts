import { z } from "zod";
import { stableHash } from "../utils/deterministicRandom.ts";
import { rankingStrategySchema } from "../utils/rankingStrategies.ts";

export const methods = [
    "mapping",
    "gathering",
    "pairwise",
    "bws",
    "qv",
] as const;
export const method = z.enum(methods);
export const activity = z.object({
    method,
    conversationSlugId: z.string().regex(/^[\w-]+$/),
});
export const project = z.object({
    projectSlug: z.string().regex(/^[\w-]+$/),
    activities: z.array(activity).nonempty(),
});
export type Project = z.infer<typeof project>;
export type Activity = z.infer<typeof activity>;
export const runPlan = z.object({
    port: z.number().int().min(1024).max(65535),
    instance: z.uuid(),
    projects: z.array(project).nonempty(),
    seed: z.string().min(1),
    rankingStrategy: rankingStrategySchema.default("cohorts"),
    startsAnonymous: z.boolean().default(false),
    perTurn: z.boolean().default(false),
    scope: z.enum(["one", "spread", "all"]),
    steps: z.number().int().min(1).max(30),
    pause: z.number().min(0).max(60),
    fault: z.enum(["none", "lost-reply"]),
});
export type Plan = z.infer<typeof runPlan>;

export function itinerary({ plan, index }: { plan: Plan; index: number }) {
    const preference = stableHash(`${plan.seed}:${String(index)}`);
    const projects =
        plan.scope === "all"
            ? plan.projects
            : [
                  plan.projects[
                      plan.scope === "one" ? 0 : index % plan.projects.length
                  ],
              ];
    return { preference, projects };
}
