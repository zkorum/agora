import { createContext } from "svelte";
import { SvelteMap } from "svelte/reactivity";

const [getExploreQueries, setExploreQueries] =
  createContext<SvelteMap<string, string>>();
export { getExploreQueries };
export function provideExploreQueries() {
  setExploreQueries(new SvelteMap());
}
