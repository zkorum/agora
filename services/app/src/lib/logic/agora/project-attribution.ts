import { z } from "zod";

import { projectOrganizationAttributionRoleValues } from "../../../../../shared/src/types/project.js";

export const projectAttributionRoleSchema = z.enum(
  projectOrganizationAttributionRoleValues,
);
export type ProjectAttributionRole = z.infer<
  typeof projectAttributionRoleSchema
>;
