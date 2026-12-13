<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  import { loadTurnstile } from "../../../../../shared/src/browser/turnstile.js";
  import {
    PHONE_SMS_TURNSTILE_ACTION,
    type TurnstileAction,
  } from "../../../../../shared/src/types/turnstile.js";

  let {
    siteKey,
    ontoken,
    action = PHONE_SMS_TURNSTILE_ACTION,
  }: {
    siteKey: string;
    ontoken: (value: string | undefined) => void;
    action?: TurnstileAction;
  } = $props();
  let attempt = $state(0);
  let failed = $state(false);

  function challenge(node: HTMLElement) {
    let disposed = false;
    let remove: (() => void) | undefined;
    function fail() {
      if (disposed) return;
      ontoken(undefined);
      failed = true;
    }
    async function render() {
      try {
        const api = await loadTurnstile();
        if (disposed) return;
        const id = api.render(node, {
          sitekey: siteKey,
          action,
          size: "flexible",
          appearance: "interaction-only",
          callback(value) {
            if (!disposed) {
              failed = false;
              ontoken(value);
            }
          },
          "expired-callback": fail,
          "error-callback": fail,
        });
        remove = () => {
          api.remove(id);
        };
      } catch {
        fail();
      }
    }
    void render();
    return () => {
      disposed = true;
      remove?.();
      ontoken(undefined);
    };
  }
</script>

{#key attempt}<div {@attach challenge}></div>{/key}
{#if failed}
  <p role="alert">{m.auth_security_check()}</p>
  <Button
    variant="neutral"
    onclick={() => {
      failed = false;
      attempt++;
    }}
  >
    {m.auth_retry()}
  </Button>
{/if}
