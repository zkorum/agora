<script lang="ts">
  import { Label } from "bits-ui";
  import type { HTMLInputAttributes } from "svelte/elements";

  import FieldLabel from "./field-label.svelte";

  let {
    label,
    value = $bindable(),
    id,
    ...input
  }: Omit<HTMLInputAttributes, "value" | "type" | "children"> & {
    label: string;
    value?: number;
  } = $props();
  const uid = $props.id();
</script>

<div class="grid min-w-0 grid-cols-1 gap-2">
  <Label.Root for={id ?? uid}
    ><FieldLabel text={label} required={input.required === true} /></Label.Root
  >
  <!-- Match Svelte's null sentinel on read so an incomplete number keeps
       its native badInput state. Callers use undefined for an empty field. -->
  <input
    {...input}
    id={id ?? uid}
    type="number"
    bind:value={
      () => value ?? null,
      (next: number | null) => {
        value = next ?? undefined;
      }
    }
    class={[
      `
        max-w-36 rounded-lg border border-sky-lighter bg-sky-white py-3
        text-base
        focus-visible:outline-primary-base
        [:where(&)]:px-4
      `,
      input.class,
    ]}
  />
</div>
