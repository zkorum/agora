<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import type { ResultInputMode } from "$logic/agora/conversation-settings.js";
  import Select from "$ui/shared/select.svelte";
  import type { SelectItem } from "$ui/shared/view-types.js";

  let {
    value,
    switchCurrentResult,
    futureOnly = false,
    dir,
    disabled,
    onchange,
  }: {
    value: ResultInputMode;
    switchCurrentResult: boolean;
    futureOnly?: boolean;
    dir: "ltr" | "rtl";
    disabled: boolean;
    onchange: (value: ResultInputMode) => void;
  } = $props();

  const items = $derived<readonly SelectItem<ResultInputMode>[]>([
    {
      value: "closing",
      label: m.result_inputs_closing(),
      description: m.result_inputs_at_close(),
    },
    {
      value: "live",
      label: m.result_inputs_live(),
      description: m.result_inputs_eligible(),
    },
  ]);
</script>

<Select
  type="single"
  variant="field"
  {dir}
  {disabled}
  {items}
  {value}
  label={m.result_inputs_title()}
  placeholder={m.result_inputs_closing()}
  hint={switchCurrentResult
    ? m.result_inputs_closed_help()
    : futureOnly
      ? m.result_inputs_future_only()
      : m.result_inputs_future_help()}
  onValueChange={(next: ResultInputMode | undefined) => {
    if (next !== undefined) onchange(next);
  }}
/>
