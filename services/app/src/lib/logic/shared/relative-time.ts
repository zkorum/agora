import type { Locale } from "#lib/paraglide/runtime.js";

const second = 1000;
const minute = 60 * second;
const hour = 60 * minute;
const day = 24 * hour;

export function parseAuthorTimestamp(
  value: string | undefined,
): number | undefined {
  if (value === undefined) return undefined;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : undefined;
}

// Match the unit boundaries of useTimeAgoIntl in the Vue app.
const units: readonly (readonly [Intl.RelativeTimeFormatUnit, number])[] = [
  ["year", 365 * day],
  ["month", 30 * day],
  ["week", 7 * day],
  ["day", day],
  ["hour", hour],
  ["minute", minute],
  ["second", second],
];

const formatters = new Map<
  Locale,
  { relative: Intl.RelativeTimeFormat; exact: Intl.DateTimeFormat }
>();

function getTimeFormatters(locale: Locale) {
  let cached = formatters.get(locale);
  if (!cached) {
    cached = {
      relative: new Intl.RelativeTimeFormat(locale, { numeric: "auto" }),
      exact: new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    };
    formatters.set(locale, cached);
  }
  return cached;
}

export function formatExactTime({
  timestamp,
  locale,
}: {
  timestamp: number;
  locale: Locale;
}): string {
  return getTimeFormatters(locale).exact.format(timestamp);
}

export function formatRelativeTime({
  timestamp,
  now,
  locale,
}: {
  timestamp: number;
  now: number;
  locale: Locale;
}): string {
  const { relative } = getTimeFormatters(locale);
  const difference = timestamp - now;
  const magnitude = Math.abs(difference);
  for (const [unit, duration] of units) {
    if (magnitude >= duration) {
      return relative.format(Math.round(difference / duration), unit);
    }
  }
  return relative.format(0, "second");
}
