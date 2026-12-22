<script lang="ts">
  import { Portal } from "bits-ui";
  import { onMount } from "svelte";
  import { SvelteMap } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";

  import { subscribeToToasts, type ToastNotice } from "./toast.js";
  import ToastItem from "./toast-item.svelte";

  let { dir }: { dir: "ltr" | "rtl" } = $props();
  const notices = new SvelteMap<string, ToastNotice>();
  const newestFirst = $derived([...notices.values()].reverse());

  function show(notice: ToastNotice): void {
    notices.set(notice.id, notice);
  }

  function dismiss(id: string): void {
    notices.delete(id);
  }

  onMount(() => subscribeToToasts({ show, dismiss }));
</script>

<Portal>
  <section
    {dir}
    aria-label={m.project_workspace_notifications()}
    aria-live="polite"
    aria-relevant="additions text"
    aria-atomic="false"
  >
    {#if newestFirst.length}
      <ol
        class="
          pointer-events-none fixed inset-e-0 bottom-0 z-110 m-0 flex max-h-1/2
          w-full max-w-sm list-none flex-col-reverse gap-4 overflow-y-auto
          overscroll-contain p-4
          sm:p-6
        "
      >
        {#each newestFirst as notice (notice.id)}
          <ToastItem {notice} onDismiss={dismiss} />
        {/each}
      </ol>
    {/if}
  </section>
</Portal>
