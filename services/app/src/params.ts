import { z } from "zod";

export const params = {
  managementSettings: z.literal("settings"),
  managementConversationSection: z.enum(["moderation", "analysis", "settings"]),
  managementEmailView: z.literal("new"),
};
