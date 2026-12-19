import { SvelteMap } from "svelte/reactivity";

interface Destination {
  href: string;
  title?: string;
}

// The workspace remounts between activities and projects. Keep private URLs
// and displayed titles in the opening account's scope across those remounts.
export function createParticipantDestinations() {
  const destinations = new Map<string, Destination>();
  const titles = new SvelteMap<string, string>();

  function trim<T>(entries: Map<string, T>) {
    if (entries.size <= 12) return;
    const oldest = entries.keys().next();
    if (!oldest.done) entries.delete(oldest.value);
  }

  return {
    remember(destination: Destination) {
      const token = crypto.randomUUID();
      destinations.set(token, destination);
      trim(destinations);
      return token;
    },
    get(token: string | undefined) {
      return token === undefined ? undefined : destinations.get(token);
    },
    rememberTitle({ pathname, title }: { pathname: string; title: string }) {
      titles.delete(pathname);
      titles.set(pathname, title);
      trim(titles);
    },
    title(pathname: string) {
      return titles.get(pathname);
    },
  };
}
