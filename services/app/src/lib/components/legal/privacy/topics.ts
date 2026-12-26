export const privacyTopics = ["retention", "providers", "rights"] as const;
export type PrivacyTopic = (typeof privacyTopics)[number];
