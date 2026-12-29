<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";

  import Button from "./button.svelte";

  let {
    message,
    label = m.auth_retry(),
    loading,
    disabled = false,
    error = false,
    retry,
  }: {
    message: string;
    label?: string;
    loading: boolean;
    disabled?: boolean;
    error?: boolean;
    retry: () => void;
  } = $props();
  const messageId = $props.id();
</script>

<div
  class={[
    "flex min-w-0 flex-wrap items-center gap-x-3",
    error ? "gap-y-1" : "gap-y-3",
  ]}
>
  <p
    id={messageId}
    role={error ? "alert" : "status"}
    class={["wrap-anywhere", error && "m-0 min-w-0 text-sm text-red-darkest"]}
    >{message}</p
  >
  <Button
    variant="neutral"
    size="control"
    class={error ? "max-w-full wrap-anywhere whitespace-normal" : ""}
    aria-describedby={messageId}
    {loading}
    {disabled}
    onclick={retry}
  >
    {label}
  </Button>
</div>
