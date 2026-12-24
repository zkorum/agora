<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";

  import ProjectSurveyNavigation from "./project-survey-navigation.svelte";

  let {
    form,
    editing,
    current,
    total,
    pending = false,
    disabled = false,
    onprevious,
  }: {
    form: string;
    editing: boolean;
    current: number;
    total: number;
    pending?: boolean;
    disabled?: boolean;
    onprevious: () => void;
  } = $props();
</script>

{#if editing}
  <Button
    variant="neutral"
    size="control"
    disabled={pending}
    onclick={onprevious}>{m.project_create_cancel()}</Button
  >
  <Button
    type="submit"
    {form}
    variant="solid"
    size="control"
    loading={pending}
    {disabled}>{m.project_survey_outer_save()}</Button
  >
{:else}
  <ProjectSurveyNavigation
    {form}
    {pending}
    {disabled}
    backLabel={m.participant_activity_back()}
    position={m.participant_survey_position({
      current: formatExactAmount(current),
      total: formatExactAmount(total),
    })}
    {onprevious}
  />
{/if}
