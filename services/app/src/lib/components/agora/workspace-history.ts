/** Navigation API entries are origin-scoped. On older browsers the caller
 * must have its own evidence that navigating Back is appropriate. */
export function previousWorkspaceEntryMatches({
  matches,
  fallback,
  distance = 1,
}: {
  matches: (url: URL) => boolean;
  fallback: boolean;
  distance?: number;
}) {
  if (window.history.length <= distance) return false;
  if (!("navigation" in window)) return fallback;
  const { navigation } = window;
  const current = navigation.currentEntry;
  const href = current && navigation.entries()[current.index - distance]?.url;
  if (!href) return false;
  const url = new URL(href);
  return url.origin === window.location.origin && matches(url);
}

/** Skip modal steps only when the entire return path still exists in this tab. */
export function backThroughWorkspaceEntries(
  expected: readonly [string, ...string[]],
) {
  if (
    !expected.every((href, index) =>
      previousWorkspaceEntryMatches({
        matches: (url) => url.href === href,
        distance: index + 1,
        fallback: false,
      }),
    )
  )
    return false;
  history.go(-expected.length);
  return true;
}
