import * as m from "#lib/paraglide/messages.js";
import { getLocale, type Locale } from "#lib/paraglide/runtime.js";

function createAmountFormatter(options: Intl.NumberFormatOptions) {
  const formatters = new Map<Locale, Intl.NumberFormat>();
  return (amount: number): string => {
    const locale = getLocale();
    let formatter = formatters.get(locale);
    if (!formatter) {
      formatter = new Intl.NumberFormat(locale, options);
      formatters.set(locale, formatter);
    }
    return formatter.format(amount);
  };
}

/** Compact counts for summaries, badges and metrics. */
export const formatAmount = createAmountFormatter({ notation: "compact" });

/** Keep every digit in integer limits and live counters. */
export const formatExactAmount = createAmountFormatter({});

export const formatPercent = createAmountFormatter({ style: "percent" });

export const formatSignedAmount = createAmountFormatter({
  signDisplay: "exceptZero",
});

export const formatSignedScore = createAmountFormatter({
  signDisplay: "exceptZero",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatCharacterCount({
  count,
  limit,
}: {
  count: number;
  limit: number;
}): string {
  return m.character_count_of_limit({
    count: formatExactAmount(count),
    limit: formatExactAmount(limit),
  });
}
