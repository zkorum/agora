<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";

  import Button from "./button.svelte";

  let {
    message,
    label = m.auth_retry(),
    loading,
    disabled = false,
    retry,
  }: {
    message: string;
    label?: string;
    loading: boolean;
    disabled?: boolean;
    retry: () => void;
  } = $props();
  const messageId = $props.id();
</script>

<div class="flex min-w-0 flex-wrap items-center gap-3">
  <p id={messageId} role="status" class="wrap-anywhere">{message}</p>
  <Button
    variant="neutral"
    size="control"
    aria-describedby={messageId}
    {loading}
    {disabled}
    onclick={retry}
  >
    {label}
  </Button>
</div>
