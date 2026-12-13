import { z } from "zod";

const organizationInvitationFrontendOrigin = z
    .url({ protocol: /^https$/, normalize: true })
    .refine(
        (value) => {
            const url = URL.parse(value);
            return url !== null && value === `${url.origin}/`;
        },
        {
            message: "Expected an HTTPS origin without credentials or a path",
        },
    );

const topicArn = z
    .string()
    .regex(/^arn:aws:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]+$/);

export const organizationInvitationSesSettingsSchema = z.object({
    ORGANIZATION_INVITATION_FRONTEND_ORIGIN:
        organizationInvitationFrontendOrigin,
    ORGANIZATION_INVITATION_SES_REGION: z
        .string()
        .regex(/^[a-z]{2}(?:-[a-z]+)+-\d+$/),
    ORGANIZATION_INVITATION_SES_ACCOUNT_ID: z.string().regex(/^\d{12}$/),
    ORGANIZATION_INVITATION_SES_FROM_ADDRESS: z.email(),
    ORGANIZATION_INVITATION_SES_CONFIGURATION_SET: z
        .string()
        .regex(/^[A-Za-z0-9_-]{1,64}$/),
    ORGANIZATION_INVITATION_SNS_TOPIC_ARN: topicArn,
    ORGANIZATION_INVITATION_SUPPRESSION_KEY: z
        .string()
        .regex(/^[a-fA-F0-9]{64}$/),
});

export type OrganizationInvitationSesSettings = z.infer<
    typeof organizationInvitationSesSettingsSchema
>;
