import { SvelteMap, SvelteSet } from "svelte/reactivity";

import type {
  PreviewAnalysisInput,
  ReadPreviewAnalysis,
} from "./preview-report-input.js";

export function createPreviewAnalysisReads(read: ReadPreviewAnalysis) {
  const results = new SvelteMap<string | undefined, PreviewAnalysisInput>();
  const pending = new SvelteSet<string | undefined>();
  let revision = 0;

  function invalidate() {
    revision++;
    pending.clear();
    results.clear();
    void load();
  }

  async function load(id?: string) {
    const previous = results.get(id);
    if (pending.has(id) || (previous && previous.kind !== "retry")) return;
    const current = results.get(undefined);
    if (current?.kind === "restricted" || current?.kind === "unavailable")
      return;
    pending.add(id);
    const started = revision;
    const input = await read(id, invalidate);
    if (started !== revision || !pending.delete(id)) return;
    if (input.kind === "restricted" || input.kind === "unavailable") {
      // A checkpoint can revoke the whole report, including in-flight history.
      pending.clear();
      results.clear();
      results.set(undefined, input);
    } else {
      results.set(id, input);
    }
  }

  return {
    reopen() {
      if (results.has(undefined) && !pending.has(undefined)) invalidate();
    },
    get voting() {
      const input = results.get(undefined);
      if (revision && (!input || input.kind === "retry"))
        return { kind: "refreshing" } as const;
      if (
        input?.kind === "gathering" ||
        input?.kind === "checkpoint" ||
        input?.kind === "retry"
      )
        return undefined;
      return input;
    },
    get gathering() {
      const input = results.get(undefined);
      return input?.kind === "gathering" ? input : undefined;
    },
    checkpoint(id: string) {
      const input = results.get(id);
      return input?.kind === "checkpoint" ? input.frame : undefined;
    },
    failed: (id?: string) => results.get(id)?.kind === "retry",
    loading: (id?: string) => pending.has(id),
    load,
  };
}

export type PreviewAnalysisReads = ReturnType<
  typeof createPreviewAnalysisReads
>;
