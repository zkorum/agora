<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  let {
    value,
    projectDefault,
    draft = false,
    disabled,
    onchange,
  }: {
    value: boolean | null;
    projectDefault?: boolean;
    draft?: boolean;
    disabled: boolean;
    onchange: (value: boolean | null) => void;
  } = $props();
  const choices = $derived(
    projectDefault === undefined && !draft
      ? [true, false]
      : [null, true, false],
  );
</script>

<fieldset class="grid gap-2" {disabled}>
  <legend class="mb-2 font-semibold">{m.pre_moderation_heading()}</legend>
  <div class="flex flex-wrap gap-2">
    {#each choices as choice (choice)}
      <Button
        type="button"
        variant={value === choice ? "primary" : "neutral"}
        aria-pressed={value === choice}
        {disabled}
        onclick={() => {
          onchange(choice);
        }}
      >
        {choice === null
          ? draft
            ? m.pre_moderation_default()
            : m.pre_moderation_inherit({
                choice: projectDefault
                  ? m.pre_moderation_on()
                  : m.pre_moderation_off(),
              })
          : choice
            ? m.pre_moderation_on()
            : m.pre_moderation_off()}
      </Button>
    {/each}
  </div>
  <p class="text-sm text-ink-light">{m.pre_moderation_hint()}</p>
</fieldset>
