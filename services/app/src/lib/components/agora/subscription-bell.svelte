<script lang="ts">
  import type { PostApiV1EmailSettingsReadData } from "#lib/api/generated/types.gen.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { page } from "$app/state";
  import {
    accountSettingsUrl,
    isAccountSettingsUrl,
  } from "$logic/agora/account-settings-url.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";

  import EmailSubscriptions from "./email-subscriptions.svelte";
  import { getProjectManagementList } from "./project-management-list.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  let {
    target,
    title,
  }: {
    target: Extract<
      PostApiV1EmailSettingsReadData["body"]["target"],
      { kind: "project" | "activity" }
    >;
    title: string;
  } = $props();
  const session = getProjectManagementSession();
  const access = getProjectManagementList();
  const label = $derived(
    target.kind === "project"
      ? m.participant_email_project()
      : m.participant_email_conversation(),
  );
  let manualOwner = $state<string>();
  const open = $derived(
    !!session.userId &&
      !isAccountSettingsUrl(page.url) &&
      (manualOwner === session.userId || session.resumeSubscription),
  );
  function setOpen(value: boolean) {
    manualOwner = value ? session.userId : undefined;
    if (!value) session.dismissSubscription();
  }
  const verifyHref = $derived(
    accountSettingsUrl({ url: page.url, open: true, action: "add-email" }).href,
  );
</script>

<Button
  variant="neutral"
  size="icon"
  aria-label={label}
  title={label}
  aria-haspopup="dialog"
  onclick={(event: MouseEvent) => {
    if (!(event.currentTarget instanceof HTMLElement)) return;
    if (!session.userId) {
      access.login?.({
        opener: event.currentTarget,
        returnTo: "current",
        resumeSubscription: true,
      });
      return;
    }
    setOpen(true);
  }}
>
  <span aria-hidden="true" class="icon-[lucide--bell] size-5"></span>
</Button>
<Dialog
  bind:open={() => open, setOpen}
  variant="participant-action"
  title={label}
  description={title}
  closeLabel={m.workspace_dialog_close()}
  dir={getTextDirection()}
>
  {#if open && session.client && session.userId}
    {#key session.userId}
      <EmailSubscriptions
        client={session.client}
        userId={session.userId}
        {target}
        {verifyHref}
        onverify={() => {
          setOpen(true);
        }}
      />
    {/key}
  {/if}
</Dialog>
