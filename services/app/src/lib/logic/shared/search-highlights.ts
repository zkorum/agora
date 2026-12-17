export function foldSearchText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Match the moderation search projection, retaining offsets into original UTF-16 text. */
export function searchHighlights({
  text,
  search,
}: {
  text: string;
  search: string;
}) {
  const needle = foldSearchText(search).trim().replace(/\s+/g, " ");
  const ranges: { start: number; end: number }[] = [];
  if (!needle) return ranges;

  const offsets: number[] = [];
  let space = false;
  let index = 0;
  for (const character of text) {
    const folded = foldSearchText(character);
    if (folded) {
      const whitespace = /\s/.test(folded);
      if (!space || !whitespace) {
        for (let remaining = folded.length; remaining > 0; remaining--)
          offsets.push(index);
      }
      space = whitespace;
    }
    index += character.length;
  }
  offsets.push(text.length);
  // Lowercase whole words to preserve contextual casing (e.g. final sigma).
  const haystack = foldSearchText(text).replace(/\s+/g, " ");
  for (let from = 0; from < haystack.length;) {
    const match = haystack.indexOf(needle, from);
    if (match < 0) break;
    from = match + needle.length;
    // A match can end inside a decomposed code point. Include it in full.
    while (from < haystack.length && offsets[from] === offsets[from - 1])
      from++;
    ranges.push({ start: offsets[match], end: offsets[from] });
  }
  return ranges;
}
