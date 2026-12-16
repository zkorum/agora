<script lang="ts">
  import { tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import type {
    ConversationEmailPreference,
    ParticipantEmailPreferences,
  } from "$state/agora/participant-onboarding.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";
  import SelectionCard from "$ui/shared/selection-card.svelte";

  import ParticipantOnboardingVerification from "./participant-onboarding-verification.svelte";

  let {
    preferences,
    projectSlug,
    conversationId,
    title,
  }: {
    preferences: ParticipantEmailPreferences;
    projectSlug: string;
    conversationId?: string;
    title: string;
  } = $props();
  const id = $props.id();
  const label = $derived(
    conversationId === undefined
      ? m.participant_email_project()
      : m.participant_email_conversation(),
  );
  const projectEnabled = $derived(preferences.projectEnabled(projectSlug));
  const projectChoice = $derived(projectEnabled ? "on" : "off");
  const savedChoice = $derived(
    conversationId === undefined
      ? projectChoice
      : preferences.conversationChoice({ projectSlug, conversationId }),
  );
  const enabled = $derived(
    savedChoice === "inherit" ? projectEnabled : savedChoice === "on",
  );
  let open = $state(false);
  let code = $state(false);
  const enteringCode = $derived(!preferences.verified && code);
  let choice = $state<ConversationEmailPreference>("inherit");
  const choices = $derived(
    conversationId === undefined
      ? (["on", "off"] as const)
      : (["inherit", "on", "off"] as const),
  );
  const onOffLabels = $derived({
    on: m.project_create_dynamic_translation_on(),
    off: m.project_create_dynamic_translation_off(),
  });
  const inheritLabel = $derived(
    m.conversation_settings_inherit_value({
      value: onOffLabels[projectChoice],
    }),
  );

  function begin() {
    code = false;
    choice = savedChoice;
    open = true;
  }
  function focusFirstField() {
    const target = preferences.verified
      ? document.querySelector<HTMLInputElement>(
          `input[name="${id}-choice"]:checked`,
        )
      : document.getElementById(`${id}-${code ? "code" : "contact"}`);
    target?.focus({ preventScroll: true });
    return target !== null && document.activeElement === target;
  }
  async function changeVerificationStep(next: "code" | "contact" | "verified") {
    if (next === "verified") preferences.confirmEmail();
    else code = next === "code";
    await tick();
    focusFirstField();
  }
  function save() {
    if (!preferences.verified) return;
    if (conversationId === undefined)
      preferences.saveProject({ projectSlug, enabled: choice === "on" });
    else preferences.saveConversation({ projectSlug, conversationId, choice });
    open = false;
  }
</script>

{#snippet changeEmail()}
  <DialogBackButton
    label={m.auth_change_email()}
    onclick={() => void changeVerificationStep("contact")}
  />
{/snippet}

<Button
  id={`${id}-bell`}
  variant="neutral"
  size="icon"
  class="min-h-11 min-w-11"
  aria-label={label}
  aria-describedby={`${id}-status`}
  title={label}
  aria-haspopup="dialog"
  onclick={begin}
>
  <span
    aria-hidden="true"
    class={[
      "size-5",
      enabled
        ? "icon-[lucide--bell-ring] text-primary-base"
        : "icon-[lucide--bell]",
    ]}
  ></span>
</Button>
<span class="sr-only" id={`${id}-status`}
  >{savedChoice === "inherit" ? inheritLabel : onOffLabels[savedChoice]}</span
>

<Dialog
  bind:open
  variant="participant-action"
  title={preferences.verified
    ? label
    : enteringCode
      ? m.auth_code_label()
      : m.participant_email_verify_for_updates()}
  backAction={enteringCode ? changeEmail : undefined}
  description={title}
  closeLabel={m.workspace_dialog_close()}
  dir={getTextDirection()}
  contentProps={{
    onEscapeKeydown(event: KeyboardEvent) {
      if (!enteringCode) return;
      event.preventDefault();
      void changeVerificationStep("contact");
    },
    onOpenAutoFocus(event: Event) {
      if (focusFirstField()) event.preventDefault();
    },
    onCloseAutoFocus(event: Event) {
      const bell = document.getElementById(`${id}-bell`);
      if (bell) {
        event.preventDefault();
        bell.focus({ preventScroll: true });
      }
    },
  }}
>
  {#if preferences.verified}
    <fieldset class="grid gap-2">
      <legend class="sr-only">
        {conversationId === undefined
          ? m.participant_email_project_opt_in()
          : label}
      </legend>
      {#each choices as value (value)}
        <SelectionCard
          compact
          mode="radio"
          name={`${id}-choice`}
          {value}
          checked={choice === value}
          onselect={() => (choice = value)}
        >
          {#snippet heading()}
            {value === "inherit" ? inheritLabel : onOffLabels[value]}
          {/snippet}
        </SelectionCard>
      {/each}
    </fieldset>
  {:else}
    <ParticipantOnboardingVerification
      {id}
      methods={["email"]}
      selection={{ method: "email", step: code ? "code" : "contact" }}
      onchoose={() => void changeVerificationStep("contact")}
      onrequestcode={() => void changeVerificationStep("code")}
      onverified={() => void changeVerificationStep("verified")}
    />
  {/if}
  {#snippet footer()}
    <Button variant="neutral" size="control" onclick={() => (open = false)}
      >{m.project_create_cancel()}</Button
    >
    {#if preferences.verified}
      <Button variant="solid" size="control" onclick={save}
        >{m.conversation_settings_save()}</Button
      >
    {:else}
      <Button
        variant="solid"
        size="control"
        type="submit"
        form={`${id}-verification-form`}
        >{code ? m.auth_confirm() : m.authoring_next()}</Button
      >
    {/if}
  {/snippet}
</Dialog>
