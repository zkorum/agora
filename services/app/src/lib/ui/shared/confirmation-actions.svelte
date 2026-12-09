<script lang="ts">
  import Button from "./button.svelte";

  let {
    cancelId,
    cancelLabel,
    cancelDisabled = false,
    confirmLabel,
    confirmDisabled = false,
    form,
    oncancel,
    onconfirm,
  }: {
    cancelId?: string;
    cancelLabel: string;
    cancelDisabled?: boolean;
    confirmLabel: string;
    confirmDisabled?: boolean;
    oncancel: () => void;
  } & (
    | { form: string; onconfirm?: never }
    | { form?: never; onconfirm: () => void }
  ) = $props();
</script>

<Button
  type="button"
  id={cancelId}
  disabled={cancelDisabled}
  variant="neutral"
  size="control"
  class="max-w-full wrap-anywhere whitespace-normal"
  onclick={oncancel}>{cancelLabel}</Button
>
<Button
  type={form === undefined ? "button" : "submit"}
  {form}
  variant="danger"
  size="control"
  class="max-w-full wrap-anywhere whitespace-normal"
  disabled={confirmDisabled}
  onclick={onconfirm}>{confirmLabel}</Button
>
