<script lang="ts">
  import type { ComponentProps, Snippet } from "svelte";

  import StatementCardHeader from "./statement-card-header.svelte";

  let {
    children,
    identity,
    edited,
    actions,
    compactBallot = false,
    highlighted = false,
  }: ComponentProps<typeof StatementCardHeader> & {
    children: Snippet;
    highlighted?: boolean;
  } = $props();
</script>

<article
  class={[
    "@container/statement-card min-w-0 rounded-xl border",
    highlighted
      ? "border-primary-light bg-primary-lightest"
      : "border-sky-lighter bg-sky-white",
  ]}
>
  <div
    class={[
      `
        px-2.5 pt-4 pb-3
        @3xs/statement-card:px-3
        @sm/statement-card:px-6 @sm/statement-card:pt-6 @sm/statement-card:pb-4
      `,
      compactBallot && "compact-ballot:p-2.5",
    ]}
  >
    <StatementCardHeader {identity} {edited} {actions} {compactBallot} />
    {@render children()}
  </div>
</article>
