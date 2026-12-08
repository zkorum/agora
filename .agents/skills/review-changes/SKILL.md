---
name: review-changes
description: Review and improve the code changed for a task. Use when asked to analyze your changes, simplify what you just built, or do a final pass for correctness, type safety, clean code, security, performance, and dead code.
---

# Review changes

Review, fix, and verify by default. For **findings only**, do not edit.
Use the requested diff, commit, or range; otherwise match this task's edits
to the working tree, including staged changes and new files. A file can contain
work from several tasks. If you can't identify the target, ask for it.
Follow the [repository instructions](../../../AGENTS.md) and the owning
service's README.

## How far to refactor

- **Fix the whole problem.** If a better internal type eliminates guards in
  twelve callers, change the type, migrate all twelve, and delete the old path.
  Preserve supported behavior and unrelated edits. File count alone is no
  reason to keep a workaround or ask for approval.
- **Get confirmation before changing data architecture.** This includes moving
  the source of truth, redesigning persisted relationships, or changing which
  services communicate, what they exchange, or their consistency and delivery
  guarantees.
  Replacing an API-to-worker queue with database polling is such a change.
  If the user hasn't approved that specific design, explain the current and
  proposed flow, the reason, and the migration or compatibility cost. Ask and
  wait before implementing it; continue independent fixes.

## What to look for

1. **Correctness.** Trace a real entry point to the result the user asked for,
   including for older supported data. Where state changes, what gets committed,
   returned, or repeated after a failure, retry, or concurrent request?
2. **Type safety.** Parse untrusted input at the boundary and carry the parsed
   value forward. If a route already parsed a Zod DTO, let the service consume
   it. Fix types that force casts, invented defaults, or repeated guards. Model
   correlated fields with a discriminated union and durable invariants with
   database constraints where expressible.
3. **Clean code.** Give each decision one owner. Reuse an existing function
   when its semantics fit. Remove pass-through helpers, parallel types, mirrored
   state, and speculative options when callers are clearer without them.
4. **Security and privacy.** Follow the requesting identity to the resource
   being read or mutated. Parsing proves shape, not permission. Check what the
   changed path exposes in responses, logs, and account-scoped caches.
5. **Performance.** Use call frequency, fan-out, and realistic input sizes to
   identify hot paths. Tune only where a representative baseline shows a cost
   worth fixing. Compare the same workload before and after; don't claim a
   speedup you couldn't measure.
6. **Dead code.** Remove what the change made obsolete, including stale comments
   and tests for retired behavior. Zero text references don't prove a route,
   export, or queue handler is dead. Check registrations and supported consumers;
   edit canonical sources and regenerate their outputs.

## When the change touches these areas

- **SvelteKit / Tailwind:** Follow the Svelte skills and the
  [app's design-system guidance](../../../services/app/README.md#coding-guidelines).
  Look for state that could be `$derived` instead of synchronized by an effect.
  Compose existing `$ui/` controls; style with Tailwind v4 utilities and shared
  tokens. If features duplicate an interaction, put it in the shared control
  and check its keyboard and focus behavior. Keep Bits UI inside its wrappers.
- **PostgreSQL:** Replica lag is a correctness question even on a cold path.
  Follow the repository's [database routing guidance](../../../AGENTS.md):
  use the primary or current transaction for
  authorization and freshness; use replicas for lag-tolerant display reads.
  Prefer `.returning()` or known values to a read after a write. On a hot path,
  count round trips and rows/columns fetched versus consumed. Compare per-row
  writes with a set-based update or bounded batches, preserving atomicity and
  accounting for lock duration and replica lag. Before adding a performance
  index, check existing ones, compare plans and timings with and without it,
  and weigh its write cost. `EXPLAIN (ANALYZE, BUFFERS)` executes the statement;
  profile writes on disposable local data.

## Verify and report

Re-read the final diff. Run the smallest check that can expose the failure;
use [test-lifecycle](../test-lifecycle/SKILL.md) when adding, changing, or
removing tests. Lead with any remaining finding or decision: `file:line`,
the scenario, and its consequence.
Then say what you fixed, what you verified, and any material gap. If there's
nothing actionable, say so. There's no quota of findings per category.
