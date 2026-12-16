<script lang="ts">
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";

  interface Props {
    label: string;
    onclick: (event: MouseEvent & { currentTarget: HTMLButtonElement }) => void;
    disabled?: boolean;
    ref?: HTMLButtonElement | null;
    floatingOnMobile?: boolean;
  }

  let {
    label,
    onclick,
    disabled = false,
    ref = $bindable(null),
    floatingOnMobile = false,
  }: Props = $props();
</script>

<Button
  variant="solid"
  size="control"
  bind:ref
  {disabled}
  {onclick}
  data-workspace-floating-action={floatingOnMobile ? "" : undefined}
  class={[floatingOnMobile && "max-md:size-14 max-md:rounded-full max-md:p-0"]}
>
  <Icon name="plus" size={20} />
  <span class={[floatingOnMobile && "max-md:sr-only"]}>{label}</span>
</Button>
