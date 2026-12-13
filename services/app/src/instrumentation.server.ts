import * as Sentry from "@sentry/sveltekit";

import { sentryEnabled } from "#lib/sentry-enabled.js";
import { sentryOptions } from "#lib/sentry-options.js";
import { building, dev } from "$app/env";

if (sentryEnabled && !building && !dev) {
  Sentry.init({
    ...sentryOptions,
    // Node reads SENTRY_TRACES_SAMPLE_RATE when no rate is provided. A zero
    // rate still inherits sampled parent traces, so always decline sampling.
    tracesSampler: () => false,
  });
}
