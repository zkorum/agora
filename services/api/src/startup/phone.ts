import { type PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import {
    config,
    log,
    phoneAuthConfig,
    phoneCountryPolicy,
    turnstileConfig,
    type PhoneAuthConfig,
} from "@/app.js";
import * as authService from "@/service/auth.js";
import { logApiError } from "@/logging/privacy.js";
import {
    createPhoneSmsBudget,
    type PhoneSmsBudget,
} from "@/service/phoneSmsBudget.js";
import { getDefaultPhoneSmsCostCents } from "@/service/phoneSmsPricing.js";
import type { PhoneCountry } from "@/shared/types/phone-country-policy.js";
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { resolveCountryPhoneAuth } from "@/service/phoneCountryPolicy.js";
import { sendEmail } from "@/service/email.js";
import { createPhoneTurnstileVerifier } from "@/service/phoneTurnstile.js";
import { localSiteverify } from "@/runtimeProviders.js";
import twilio from "twilio";
import type { FastifyInstance } from "fastify";

function initializePhoneAuth({
    phoneAuthConfig,
    budget,
}: {
    phoneAuthConfig: PhoneAuthConfig;
    budget: PhoneSmsBudget;
}): authService.PhoneAuth {
    if (phoneAuthConfig.mode === "disabled") {
        return phoneAuthConfig;
    }
    const delivery: authService.PhoneOtpDelivery =
        phoneAuthConfig.delivery.type === "local"
            ? phoneAuthConfig.delivery
            : {
                  type: "twilio",
                  budget,
                  client: twilio(
                      phoneAuthConfig.delivery.accountSid,
                      phoneAuthConfig.delivery.authToken,
                  ),
                  serviceSid: phoneAuthConfig.delivery.serviceSid,
              };
    return {
        mode: phoneAuthConfig.mode,
        delivery,
        minimumResponseTimeMs: config.PHONE_LOGIN_ONLY_RESPONSE_MIN_MS,
        responseJitterMs: config.PHONE_LOGIN_ONLY_RESPONSE_JITTER_MS,
    };
}

export function configurePhone({
    db,
    server,
    peppers,
}: {
    db: PostgresDatabase;
    server: FastifyInstance;
    peppers: string[];
}) {
    const alertRecipient = config.PHONE_SMS_BUDGET_ALERT_EMAIL;
    const phoneSmsCosts = new Map<PhoneCountry, number>();
    for (const country of phoneCountryPolicy.authenticationCountries) {
        const cost =
            config.PHONE_SMS_COST_CENTS_BY_COUNTRY[country] ??
            getDefaultPhoneSmsCostCents(country);
        if (cost !== undefined) phoneSmsCosts.set(country, cost);
    }
    const phoneSmsBudget = createPhoneSmsBudget({
        db,
        logError: (error) => {
            logApiError({
                logger: log,
                level: "error",
                event: { event: "application_error", failure: "phoneBudget" },
                error,
            });
        },
        costEstimates: phoneSmsCosts,
        sendAlert:
            alertRecipient === undefined
                ? undefined
                : async ({ subject, text }) => {
                      await sendEmail({
                          to: alertRecipient,
                          subject,
                          text,
                          purpose: "budget_alert",
                      });
                  },
    });
    const phoneAuth = initializePhoneAuth({
        phoneAuthConfig,
        budget: phoneSmsBudget,
    });
    if (phoneAuth.mode !== "disabled" && phoneAuth.delivery.type === "twilio") {
        phoneSmsBudget.start();
        server.addHook("onClose", async () => {
            await phoneSmsBudget.shutdown();
        });
    }

    async function getEffectivePhoneAuth({
        forVerification = false,
        phoneNumber,
    }: {
        forVerification?: boolean;
        phoneNumber?: string;
    } = {}): Promise<authService.PhoneAuth> {
        if (
            phoneAuth.mode === "disabled" ||
            phoneCountryPolicy.authenticationCountries.length === 0
        )
            return { mode: "disabled" };
        const country =
            phoneNumber === undefined
                ? undefined
                : parsePhoneNumberFromString(phoneNumber)?.country;
        const countryAuth =
            phoneNumber === undefined
                ? phoneAuth
                : resolveCountryPhoneAuth({
                      phoneAuth,
                      country,
                      policy: phoneCountryPolicy,
                  });
        if (countryAuth.mode === "disabled") return countryAuth;
        const budgetMode =
            countryAuth.delivery.type === "twilio"
                ? await phoneSmsBudget.getMode({ forVerification, country })
                : "enabled";
        if (budgetMode === "disabled") return { mode: "disabled" };
        if (
            countryAuth.mode === "login_only" ||
            budgetMode === "login_only" ||
            phoneCountryPolicy.registrationCountries.length === 0
        ) {
            return { ...countryAuth, mode: "login_only" };
        }
        return countryAuth;
    }

    return {
        getEffectivePhoneAuth,
        turnstile: turnstileConfig.enabled
            ? createPhoneTurnstileVerifier({
                  fetchSiteverify: config.AGORA_SIMULATION_ID
                      ? localSiteverify
                      : undefined,
                  secretKey: turnstileConfig.secretKey,
                  allowedHostnames: turnstileConfig.allowedHostnames,
                  log,
              })
            : undefined,
        peppers,
        minutesBeforeSmsCodeExpiry: config.MINUTES_BEFORE_SMS_OTP_EXPIRY,
        throttleSmsSecondsInterval: config.THROTTLE_SMS_SECONDS_INTERVAL,
    };
}
