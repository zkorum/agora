<script lang="ts">
  import { onDestroy } from "svelte";

  import { turnstileSiteKey } from "#lib/api/phone-turnstile.js";

  import { MAPPING_GENERATION_TURNSTILE_ACTION } from "../../../../../shared/src/types/turnstile.js";
  import PhoneSecurityCheck from "./phone-security-check.svelte";

  let pending = $state.raw<(token?: string) => void>();

  function finish(token?: string) {
    pending?.(token);
    pending = undefined;
  }
  function cancel() {
    finish();
  }
  onDestroy(cancel);

  export function getCancel() {
    return pending ? cancel : undefined;
  }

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
  <div
    class="
      grid w-full max-w-80 gap-2
      [&>div]:leading-0
    "
  >
    <PhoneSecurityCheck
      siteKey={turnstileSiteKey}
      action={MAPPING_GENERATION_TURNSTILE_ACTION}
      ontoken={(token: string | undefined) => {
        if (token) finish(token);
      }}
    />
  </div>
{/if}
