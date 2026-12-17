<script lang="ts">
  import CheckboxField from "$ui/shared/checkbox-field.svelte";

  import { nextSurveySemanticVersion } from "../../../../../shared/src/projectSurvey.js";

  let {
    label,
    hint,
    version = $bindable(),
    confirmedVersion,
    disabled,
  }: {
    label: string;
    hint: string;
    version: number | undefined;
    confirmedVersion: number | undefined;
    disabled: boolean;
  } = $props();
  const hintId = $props.id();
</script>

<div class="border-s-2 border-sky-lighter ps-3 text-sm">
  <CheckboxField
    {label}
    disabled={disabled || confirmedVersion === Number.MAX_SAFE_INTEGER}
    bind:checked={
      () => (version ?? 1) > (confirmedVersion ?? 1),
      (checked: boolean) => {
        version = checked
          ? nextSurveySemanticVersion(confirmedVersion)
          : confirmedVersion;
      }
    }
    aria-describedby={hintId}
  />
  <p id={hintId} class="text-ink-light">{hint}</p>
</div>
