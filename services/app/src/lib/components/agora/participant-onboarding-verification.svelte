<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import type { PracticeVerificationMethod } from "$logic/agora/participant-verification.js";
  import type { parseSignInPhone } from "$logic/agora/sign-in-phone.js";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import SixDigitInput from "$ui/shared/six-digit-input.svelte";

  let {
    id,
    methods,
    selection,
    onrequestcode,
    onchoose,
    onverified,
  }: {
    id: string;
    methods: readonly PracticeVerificationMethod[];
    selection:
      | {
          method: PracticeVerificationMethod;
          step: "contact" | "code";
        }
      | undefined;
    onrequestcode: () => void;
    onchoose: (method: PracticeVerificationMethod) => void;
    onverified: (method: PracticeVerificationMethod) => void;
  } = $props();

  const contactPlaceholders = {
    email: "participant@example.com",
    phone: "+1 202-555-0142",
  };
  const method = $derived(selection?.method);
  const loadPhoneValidation = () => import("$logic/agora/sign-in-phone.js");
  let phoneValidation = $derived(
    method === "phone" && selection?.step === "contact"
      ? loadPhoneValidation()
      : undefined,
  );
  let contact = $state("");
  let invalidPhone = $state(false);
  let code = $state("");

  function verify({
    event,
    parsePhone,
  }: {
    event: SubmitEvent;
    parsePhone?: typeof parseSignInPhone;
  }) {
    event.preventDefault();
    if (!method || !methods.includes(method)) return;
    if (selection?.step === "contact") {
      if (
        method === "phone" &&
        !parsePhone?.({ input: contact, country: undefined })
      ) {
        invalidPhone = true;
        document.getElementById(`${id}-contact`)?.focus();
        return;
      }
      code = "";
      onrequestcode();
      return;
    }
    if (!/^[0-9]{6}$/.test(code)) {
      document.getElementById(`${id}-code`)?.focus();
      return;
    }
    onverified(method);
  }
</script>

{#snippet verificationForm(parsePhone?: typeof parseSignInPhone)}
  <form
    id={`${id}-verification-form`}
    onsubmit={(event) => {
      verify({ event, parsePhone });
    }}
    class="mx-auto grid max-w-md gap-4"
  >
    {#if selection?.step === "contact"}
      <Field
        label={method === "phone" ? m.auth_phone() : m.auth_email()}
        placeholder={method && contactPlaceholders[method]}
        bind:value={contact}
        error={invalidPhone ? m.auth_invalid_phone() : undefined}
        inputProps={{
          id: `${id}-contact`,
          type: method === "phone" ? "tel" : "email",
          dir: "ltr",
          autocomplete: "off",
          required: true,
          oninput: () => (invalidPhone = false),
        }}
      />
    {:else}
      <SixDigitInput
        inputId={`${id}-code`}
        label={m.auth_code_label()}
        hint={m.participant_verification_code_hint()}
        bind:value={code}
        autocomplete="off"
        required
      />
    {/if}
  </form>
{/snippet}

{#if phoneValidation}
  {#await phoneValidation}
    <p role="status">{m.selector_loading()}</p>
  {:then phone}
    <div
      {@attach (element: HTMLDivElement) => {
        element
          .querySelector<HTMLInputElement>("input")
          ?.focus({ preventScroll: true });
      }}
    >
      {@render verificationForm(phone.parseSignInPhone)}
    </div>
  {:catch}
    <p role="alert">{m.auth_request_error()}</p>
    <Button
      variant="neutral"
      size="control"
      onclick={() => (phoneValidation = loadPhoneValidation())}
      >{m.auth_retry()}</Button
    >
  {/await}
{:else if method}
  {@render verificationForm()}
{:else}
  <div class="mx-auto grid max-w-md gap-3">
    {#each methods as option (option)}
      <Button
        id={`${id}-${option}`}
        variant="tinted-outline"
        size="control"
        onclick={() => {
          onchoose(option);
        }}
      >
        <span
          aria-hidden="true"
          class={[
            option === "phone"
              ? "icon-[lucide--smartphone]"
              : "icon-[lucide--mail]",
            "size-5",
          ]}
        ></span>
        {option === "phone"
          ? m.participant_verification_phone()
          : m.participant_verification_email()}
      </Button>
    {/each}
  </div>
{/if}
