<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import Field from "$ui/shared/field.svelte";

  import { organizationHandle } from "../../../../../shared/src/types/organization-handles.js";

  let {
    id,
    value,
    onedit,
    disabled,
    invalid,
    taken = false,
    footerAction,
  }: {
    id?: string;
    value: string;
    onedit: (value: string) => void;
    disabled: boolean;
    invalid: boolean;
    taken?: boolean;
    footerAction?: Snippet;
  } = $props();
</script>

<Field
  label={m.org_handle()}
  bind:value={
    () => value,
    (input: string) => {
      onedit(input.replace(/^@/, "").toLowerCase());
    }
  }
  error={taken
    ? m.org_handle_taken()
    : invalid
      ? m.org_handle_hint()
      : undefined}
  inputProps={{
    id,
    required: true,
    maxlength: organizationHandle.maxLength ?? undefined,
    dir: "ltr",
    disabled,
    autocapitalize: "none",
    autocomplete: "off",
    spellcheck: false,
    "aria-describedby": footerAction && id ? `${id}-preview` : undefined,
  }}
  {footerAction}
/>
