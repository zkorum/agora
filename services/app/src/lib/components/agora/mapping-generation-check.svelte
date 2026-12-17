<script lang="ts">
  import { onDestroy } from "svelte";

  import { turnstileSiteKey } from "#lib/api/phone-turnstile.js";
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  import { MAPPING_GENERATION_TURNSTILE_ACTION } from "../../../../../shared/src/types/turnstile.js";
  import PhoneSecurityCheck from "./phone-security-check.svelte";

  let pending = $state.raw<(token?: string) => void>();

  function finish(token?: string) {
    pending?.(token);
    pending = undefined;
  }
  onDestroy(() => {
    finish();
  });

  export async function verify(current: () => boolean) {
    if (!turnstileSiteKey) throw new Error("Mapping verification unavailable");
    if (pending || !current()) return;
    const token = await new Promise<string | undefined>((resolve) => {
      pending = resolve;
    });
    return current() ? token : undefined;
  }
</script>

{#if pending && turnstileSiteKey}
  <div class="grid w-full max-w-80 gap-2">
    <PhoneSecurityCheck
      siteKey={turnstileSiteKey}
      action={MAPPING_GENERATION_TURNSTILE_ACTION}
      ontoken={(token: string | undefined) => {
        if (token) finish(token);
      }}
    />
    <Button
      variant="neutral"
      type="button"
      onclick={() => {
        finish();
      }}>{m.project_create_cancel()}</Button
    >
  </div>
{/if}
