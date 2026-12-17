<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, untrack } from "svelte";

  import {
    changeSettingsUsername,
    readProfileUsername,
  } from "#lib/api/account-setup.js";
  import { readUncachedOutcome } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";

  import {
    MAX_LENGTH_USERNAME,
    MIN_LENGTH_USERNAME,
  } from "../../../../../shared/src/shared.js";
  import { zodUsername } from "../../../../../shared/src/types/zod.js";
  import type { AccountSettingsUser } from "./view-types.js";

  let {
    account,
    initial,
    onback,
  }: { account: AccountSettingsUser; initial: string; onback: () => void } =
    $props();
  const queryClient = useQueryClient();
  const controller = new AbortController();
  onDestroy(() => {
    controller.abort();
  });
  let expected = $state(untrack(() => initial));
  let username = $state(untrack(() => initial));
  let error = $state("");
  let busy = $state(false);
  let uncertain = $state(false);
  const key = $derived(["participant-username", account.userId]);

  function showConfirmedUsername(saved: string) {
    void queryClient.cancelQueries({ queryKey: key });
    queryClient.setQueryData(key, saved);
  }

  async function check() {
    const client = account.settingsClient;
    const saved = await readUncachedOutcome({
      signal: controller.signal,
      read: () =>
        readProfileUsername({
          client,
          expectedUserId: account.userId,
          signal: controller.signal,
        }),
    });
    if (controller.signal.aborted) return;
    showConfirmedUsername(saved);
    if (saved === username) onback();
    else {
      expected = saved;
      error = m.settings_username_changed({ username: saved });
      uncertain = false;
    }
  }
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    if (!zodUsername.safeParse(username).success) {
      error = m.settings_username_rules();
      return;
    }
    busy = true;
    try {
      if (uncertain) {
        await check();
        return;
      }
      const outcome = await changeSettingsUsername({
        client: account.settingsClient,
        signal: controller.signal,
        body: {
          expectedUserId: account.userId,
          expectedUsername: expected,
          username,
        },
      });
      if (controller.signal.aborted) return;
      if (outcome === "saved") {
        showConfirmedUsername(username);
        onback();
      } else if (outcome === "changed" || outcome === "unconfirmed") {
        uncertain = true;
        await check();
      } else error = m.auth_username_taken();
    } catch {
      if (controller.signal.aborted) return;
      error = uncertain
        ? m.settings_change_unconfirmed()
        : m.auth_request_error();
    } finally {
      busy = false;
    }
  }
</script>

<form class="grid gap-4" onsubmit={submit}>
  <Field
    label={m.settings_username()}
    labelSize="base"
    bind:value={username}
    readonly={busy || uncertain}
    error={error || undefined}
    hint={m.settings_username_rules()}
    inputProps={{
      autocomplete: "username",
      autocapitalize: "none",
      spellcheck: false,
      required: true,
      minlength: MIN_LENGTH_USERNAME,
      maxlength: MAX_LENGTH_USERNAME,
      pattern: "[a-z0-9_]+",
      oninput: () => {
        error = "";
      },
    }}
  />
  <div class="flex flex-wrap justify-end gap-2">
    <Button variant="neutral" size="control" onclick={onback}
      >{m.project_create_cancel()}</Button
    >
    <Button
      variant="solid"
      size="control"
      type="submit"
      loading={busy}
      disabled={busy || (!uncertain && (!username || username === expected))}
    >
      {uncertain ? m.org_check_again() : m.conversation_settings_save()}
    </Button>
  </div>
</form>
