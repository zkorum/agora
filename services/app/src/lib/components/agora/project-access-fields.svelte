<script lang="ts">
  import dropdownIcon from "#lib/assets/agora/project-creation/dropdown.svg";
  import emailIcon from "#lib/assets/agora/project-creation/email.svg";
  import * as m from "#lib/paraglide/messages.js";
  import {
    type CreateProjectInput,
    projectEmailUpdatesSchema,
  } from "$logic/agora/project-creation.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Field from "$ui/shared/field.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import Select from "$ui/shared/select.svelte";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import ParticipationModeField from "./participation-mode-field.svelte";
  import {
    projectEmailUpdatesLabels,
    projectParticipationModeLabel,
  } from "./project-presentation.js";

  type Authentication = CreateProjectInput["authentication"];
  type EmailUpdates = CreateProjectInput["emailUpdates"];

  let {
    id,
    layout,
    direction,
    disabled,
    authentication = $bindable(),
    emailUpdates = $bindable(),
    contactEmail = $bindable(),
    showContactEmail,
    contactEmailRequired,
    contactEmailError,
    emailTypeMismatch = $bindable(false),
  }: {
    id: string;
    layout: "creation" | "settings";
    direction: "ltr" | "rtl";
    disabled: boolean;
    authentication: Authentication;
    emailUpdates: EmailUpdates;
    contactEmail: string;
    showContactEmail: boolean;
    contactEmailRequired: boolean;
    contactEmailError?: string;
    emailTypeMismatch?: boolean;
  } = $props();

  const heading = $derived(layout === "creation" ? "h2" : "h3");
  const emailLabels = $derived(projectEmailUpdatesLabels());
  let confirmEmailSwitch = $state(false);
  let emailTrigger = $state.raw<HTMLElement | null>(null);
  let cancelButton = $state.raw<HTMLElement | null>(null);
  const emailItems = $derived(
    projectEmailUpdatesSchema.options.map((value) => ({
      value,
      label: emailLabels[value],
    })),
  );

  function changeAuthentication(value: Authentication): void {
    if (value === authentication) return;
    authentication = value;
    if (value !== "email_verification" && emailUpdates === "ask") {
      emailUpdates = "off";
      showSuccessToast({
        id: "project-email-updates-turned-off",
        message: m.project_create_email_updates_turned_off(),
      });
    }
  }

  function changeEmailUpdates(value: EmailUpdates | undefined): void {
    if (value === undefined || value === emailUpdates) return;
    if (value === "ask" && authentication !== "email_verification") {
      confirmEmailSwitch = true;
      return;
    }
    emailUpdates = value;
  }

  function switchAndAsk(): void {
    if (disabled || !confirmEmailSwitch) return;
    authentication = "email_verification";
    emailUpdates = "ask";
    confirmEmailSwitch = false;
  }
</script>

{#snippet indicator()}<img src={dropdownIcon} alt="" />{/snippet}

<section
  id={`${id}-authentication`}
  aria-label={layout === "creation"
    ? m.project_create_authentication()
    : undefined}
  tabindex="-1"
  class={[
    "flex shrink-0 scroll-mt-3 flex-col gap-6",
    layout === "creation" && "border-t border-sky-lighter pt-7",
  ]}
>
  <ParticipationModeField
    {heading}
    dir={direction}
    value={authentication}
    onchange={changeAuthentication}
    {disabled}
  />
</section>
<section
  id={`${id}-email`}
  aria-label={layout === "creation"
    ? m.project_create_email_updates()
    : undefined}
  tabindex="-1"
  class={[
    `
      flex shrink-0 scroll-mt-3 flex-col gap-2
      sm:gap-6
    `,
    layout === "creation" && "border-t border-sky-lighter pt-7",
  ]}
>
  <div class="flex flex-col gap-1">
    <svelte:element
      this={heading}
      class={[
        "m-0 font-semibold text-ink-darker",
        heading === "h2" ? "text-lg" : "text-base",
      ]}>{m.project_create_email_updates()}</svelte:element
    >
    <p
      class="m-0 text-base text-ink-light"
      id={`${id}-email-updates-description`}
    >
      {m.project_create_email_updates_description()}
    </p>
  </div>
  <Select
    type="single"
    variant="field"
    dir={direction}
    items={emailItems}
    placeholder={m.project_create_email_off()}
    bind:value={() => emailUpdates, changeEmailUpdates}
    bind:triggerRef={emailTrigger}
    rootProps={{ name: "emailUpdates", required: true }}
    triggerProps={{
      "aria-label": m.project_create_email_updates(),
      "aria-describedby": `${id}-email-updates-description`,
    }}
    {disabled}
    {indicator}
  >
    {#snippet leading()}
      {#if emailUpdates === "off"}
        <img src={emailIcon} alt="" />
      {:else}
        <Icon name="mail" size={20} />
      {/if}
    {/snippet}
  </Select>
  {#if emailUpdates === "ask" || showContactEmail}
    <Field
      label={m.project_create_contact_email()}
      error={contactEmailError}
      hint={m.project_create_contact_email_public()}
      bind:value={contactEmail}
      inputProps={{
        id: `${id}-contact-email`,
        name: "contactEmail",
        type: "email",
        oninput: (event: Event) => {
          if (event.currentTarget instanceof HTMLInputElement)
            emailTypeMismatch = event.currentTarget.validity.typeMismatch;
        },
        autocomplete: "off",
        required: contactEmailRequired,
        disabled,
      }}
    />
  {/if}
</section>
<Dialog
  internal
  reopen={() => {
    if (!disabled) confirmEmailSwitch = true;
  }}
  headingRole="confirmation"
  bind:open={confirmEmailSwitch}
  title={m.project_email_updates_switch_title()}
  description={m.project_email_updates_switch_description({
    mode: projectParticipationModeLabel(authentication),
  })}
  closeLabel={m.workspace_dialog_close()}
  dir={direction}
  contentProps={{
    onOpenAutoFocus: (event: Event) => {
      if (cancelButton) {
        event.preventDefault();
        cancelButton.focus({ preventScroll: true });
      }
    },
    onCloseAutoFocus: (event: Event) => {
      if (emailTrigger?.isConnected && !disabled) {
        event.preventDefault();
        emailTrigger.focus({ preventScroll: true });
      }
    },
  }}
>
  <div
    class="
      flex flex-wrap justify-end gap-2 p-1
      [&_button]:max-w-full [&_button]:wrap-anywhere
      [&_button]:whitespace-normal
    "
  >
    <Button
      variant="neutral"
      size="control"
      bind:ref={cancelButton}
      onclick={() => (confirmEmailSwitch = false)}
    >
      {m.project_create_cancel()}
    </Button>
    <Button variant="solid" size="control" {disabled} onclick={switchAndAsk}>
      {m.project_email_updates_switch_confirm()}
    </Button>
  </div>
</Dialog>
