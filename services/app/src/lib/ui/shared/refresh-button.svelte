<script lang="ts">
  import { onDestroy } from "svelte";

  import * as m from "#lib/paraglide/messages.js";

  import Button from "./button.svelte";
  import PullToRefresh from "./pull-to-refresh.svelte";
  import { showErrorToast } from "./toast.js";

  let {
    onrefresh,
    disabled = false,
  }: {
    onrefresh: () => Promise<unknown>;
    disabled?: boolean;
  } = $props();

  let pending = $state<"button" | "pull">();
  let destroyed = false;
  onDestroy(() => {
    destroyed = true;
  });

  async function refresh(source: "button" | "pull") {
    if (disabled || pending) return;
    pending = source;
    // Let fast reads update the page immediately while the pull settles.
    const minimum =
      source === "pull"
        ? new Promise<void>((resolve) => setTimeout(resolve, 450))
        : undefined;
    try {
      await onrefresh();
    } catch {
      // Query observers provide their own Retry UI; cover rejected handlers too.
      if (!destroyed)
        showErrorToast({ id: "refresh", message: m.refresh_failed() });
    } finally {
      if (minimum) await minimum;
      pending = undefined;
    }
  }
</script>

<!-- Keep a keyboard and screen reader alternative to the touch gesture. -->
<span
  class="
    inline-flex
    max-md:not-focus-within:sr-only
  "
>
  <Button
    variant="quiet"
    size="icon"
    title={m.refresh()}
    aria-label={m.refresh()}
    loading={pending === "button"}
    disabled={disabled || pending === "pull"}
    onclick={() => refresh("button")}
  >
    <span class="icon-[lucide--refresh-cw] size-4" aria-hidden="true"></span>
  </Button>
</span>

<PullToRefresh
  disabled={disabled || pending === "button"}
  refreshing={pending === "pull"}
  onrefresh={() => void refresh("pull")}
/>
<span aria-live="polite" class="sr-only">
  {pending === "button" ? m.workspace_page_loading() : ""}
</span>
