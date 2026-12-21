<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Select from "$ui/shared/select.svelte";

  let {
    value,
    projectDefault,
    gathering = false,
    dir,
    disabled,
    onchange,
  }: {
    value: boolean | null;
    projectDefault?: boolean;
    gathering?: boolean;
    dir: "ltr" | "rtl";
    disabled: boolean;
    onchange: (value: boolean | null) => void;
  } = $props();
  const effective = $derived(value ?? projectDefault);
  const label = $derived(
    gathering ? m.gathering_approval_heading() : m.pre_moderation_heading(),
  );
  const inheritLabel = $derived(
    projectDefault === undefined
      ? m.pre_moderation_default()
      : m.pre_moderation_inherit({
          choice: projectDefault
            ? m.pre_moderation_on()
            : m.pre_moderation_off(),
        }),
  );
</script>

<Select
  type="single"
  variant="field"
  {dir}
  {disabled}
  {label}
  placeholder={label}
  hint={gathering
    ? undefined
    : effective === undefined
      ? m.pre_moderation_inherit_hint()
      : effective
        ? m.pre_moderation_on_hint()
        : m.pre_moderation_off_hint()}
  value={value === null ? "inherit" : value ? "on" : "off"}
  items={[
    { value: "inherit", label: inheritLabel },
    { value: "on", label: m.pre_moderation_on() },
    { value: "off", label: m.pre_moderation_off() },
  ]}
  onValueChange={(next) => {
    if (next !== undefined) onchange(next === "inherit" ? null : next === "on");
  }}
/>
