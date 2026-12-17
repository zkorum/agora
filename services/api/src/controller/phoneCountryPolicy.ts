import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { z } from "zod";
import {
    phonePolicyResponseSchema,
    type PhonePolicyResponse,
} from "@/shared/types/phone-country-policy.js";

interface PhoneCountryPolicyOptions {
    getPolicy: () => Promise<PhonePolicyResponse>;
}

export const phoneCountryPolicyRoutes: FastifyPluginCallbackZod<
    PhoneCountryPolicyOptions
> = (api, { getPolicy }, done) => {
    api.post(
        "/phone/policy",
        {
            schema: {
                body: z.strictObject({}),
                response: { 200: phonePolicyResponseSchema },
                security: [],
            },
        },
        getPolicy,
    );
    done();
};
