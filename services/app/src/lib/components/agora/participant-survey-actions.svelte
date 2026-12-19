<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  import ProjectSurveyNavigation from "./project-survey-navigation.svelte";

  let {
    form,
    editing,
    pending = false,
    disabled = false,
    onprevious,
  }: {
    form: string;
    editing: boolean;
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
    {disabled}>{m.conversation_settings_save()}</Button
  >
{:else}
  <ProjectSurveyNavigation
    {form}
    {pending}
    {disabled}
    backLabel={m.participant_activity_back()}
    {onprevious}
  />
{/if}
