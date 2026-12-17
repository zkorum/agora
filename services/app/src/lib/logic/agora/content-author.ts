import type { Locale } from "#lib/paraglide/runtime.js";

/** Only an explicitly public username may seed a personal avatar. */
export type ContentAuthor = Readonly<
  (
    | { username: string; name?: string; imageUrl?: never }
    | { username?: undefined; name: string; imageUrl?: string }
  ) & {
    initials?: string;
    detail?: string;
    timestamp?: number;
  }
>;

export function contentAuthorName(author: ContentAuthor): string {
  return author.username === undefined
    ? author.name
    : (author.name ?? author.username);
}

let segmenter: Intl.Segmenter | undefined;

export function contentAuthorInitials({
  author,
  locale,
}: {
  author: ContentAuthor;
  locale: Locale;
}): string {
  if (author.initials !== undefined) return author.initials;
  segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  let initials = "";
  let count = 0;
  for (const { segment } of segmenter.segment(
    contentAuthorName(author).trim(),
  )) {
    initials += segment;
    if (++count === 2) break;
  }
  return initials.toLocaleUpperCase(locale);
}
