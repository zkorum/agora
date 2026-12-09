import { z } from "zod";

function uniqueIds(rows: readonly { id: string }[]) {
  return new Set(rows.map((row) => row.id)).size === rows.length;
}

// Drafts may be incomplete. Final content and field constraints are checked
// against the selected method and response format when creating the activity.
export const draftAuthoringContentSchema = z.strictObject({
  statements: z
    .array(z.strictObject({ id: z.string().min(1), content: z.string() }))
    .refine(uniqueIds, "Duplicate statement identity"),
  format: z.array(
    z.strictObject({
      fieldId: z.uuid(),
      label: z.string(),
      required: z.boolean(),
      characterLimit: z.number().int(),
    }),
  ),
  responses: z
    .array(
      z.strictObject({
        id: z.string().min(1),
        answers: z.array(
          z.strictObject({ fieldId: z.uuid(), value: z.string() }),
        ),
      }),
    )
    .refine(uniqueIds, "Duplicate response identity"),
});
