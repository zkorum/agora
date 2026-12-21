<script lang="ts">
  import CheckboxField from "$ui/shared/checkbox-field.svelte";

  let {
    label,
    hint,
    textChangeIsSemantic = $bindable(),
    disabled,
  }: {
    label: string;
    hint: string;
    textChangeIsSemantic: boolean | undefined;
    disabled: boolean;
  } = $props();
  const hintId = $props.id();
</script>

<div class="border-s-2 border-sky-lighter ps-3 text-sm">
  <CheckboxField
    {label}
    {disabled}
    bind:checked={
      () => textChangeIsSemantic ?? false,
      (checked: boolean) => {
        textChangeIsSemantic = checked || undefined;
      }
    }
    aria-describedby={hintId}
  />
  <p id={hintId} class="text-ink-light">{hint}</p>
</div>
