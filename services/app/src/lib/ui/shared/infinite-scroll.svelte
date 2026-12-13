<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";

  import Button from "./button.svelte";
  import Spinner from "./spinner.svelte";

  let {
    more,
    busy,
    failed,
    loadMore,
    auto = true,
    onmanual,
  }: {
    more: boolean;
    busy: boolean;
    failed: boolean;
    loadMore: () => void;
    auto?: boolean;
    onmanual?: (event: MouseEvent) => void;
  } = $props();

  const canObserve = $derived(auto && more && !busy && !failed);
  const complete = $derived(!more && !failed);
  let firstNewIndex = $state<number>();
  const keepingFocus = $derived(firstNewIndex !== undefined);

  function items(marker: HTMLElement) {
    return marker.parentElement?.querySelectorAll<HTMLElement>(
      "article, tbody > tr",
    );
  }

  function loadManually(event: MouseEvent) {
    if (busy || complete) return;
    if (onmanual) {
      onmanual(event);
      return;
    }

    const button = event.currentTarget;
    if (
      button instanceof HTMLElement &&
      button === document.activeElement &&
      button.parentElement
    ) {
      firstNewIndex = items(button.parentElement)?.length;
    }
    loadMore();
  }

  function continueReading(marker: HTMLElement) {
    if (
      firstNewIndex === undefined ||
      busy ||
      failed ||
      !marker.contains(document.activeElement)
    )
      return;
    const firstNew = items(marker)?.item(firstNewIndex);
    if (!firstNew) return;
    if (!firstNew.hasAttribute("tabindex")) firstNew.tabIndex = -1;
    firstNew.focus();
  }

  function observeEnd(marker: HTMLElement) {
    if (typeof IntersectionObserver !== "function") return;
    let active = true;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!active || !entries[entries.length - 1]?.isIntersecting) return;
        disconnect();
        if (
          canObserve &&
          marker.isConnected &&
          !marker.contains(document.activeElement)
        )
          loadMore();
      },
      { root: marker.closest("main"), rootMargin: "0px 0px 96px 0px" },
    );
    function disconnect() {
      active = false;
      observer.disconnect();
    }
    observer.observe(marker);
    return disconnect;
  }
</script>

{#if !complete || keepingFocus}
  <div
    class="flex justify-center"
    {@attach continueReading}
    {@attach canObserve ? observeEnd : undefined}
  >
    <!-- Native disabling or removing a focused button drops focus to the body.
         Keep it until focus moves, even when the last page is empty. -->
    <Button
      variant="neutral"
      size="control"
      loading={busy && !keepingFocus}
      aria-disabled={busy || complete}
      aria-busy={busy}
      onclick={loadManually}
      onblur={() => {
        firstNewIndex = undefined;
      }}
    >
      {#if busy && keepingFocus}<Spinner />{/if}
      {complete
        ? m.authoring_done()
        : failed
          ? m.project_create_retry()
          : m.explore_load_more()}
    </Button>
  </div>
{/if}
