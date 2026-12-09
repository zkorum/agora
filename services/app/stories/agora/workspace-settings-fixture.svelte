<script lang="ts">
  import type { Snippet } from "svelte";

  import { accountSettingsPreview } from "#lib/mock-data.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import type {
    AccountDeletion,
    AccountSettingsPreview,
  } from "$components/agora/view-types.js";
  import WorkspaceSettings from "$components/agora/workspace-settings.svelte";
  import type { WorkspaceUser } from "$ui/agora/view-types.js";

  let {
    user,
    dir,
    children: shell,
  }: {
    user: WorkspaceUser | undefined;
    dir: "ltr" | "rtl";
    children: Snippet<
      [
        {
          account: WorkspaceUser | undefined;
          onsettings: (opener: HTMLElement) => void;
        },
      ]
    >;
  } = $props();
  let account = $derived<AccountSettingsPreview | undefined>(
    user?.username
      ? { ...accountSettingsPreview, username: user.username }
      : undefined,
  );
  let locale = $derived<Locale>(dir === "rtl" ? "ar" : "en");
  const deletion: AccountDeletion = {
    kind: "preview",
    confirm() {
      account = undefined;
      return undefined;
    },
  };
</script>

<WorkspaceSettings
  {dir}
  {locale}
  onLocaleChange={(next: Locale) => (locale = next)}
  deletion={account && deletion}
  preview={account && {
    account,
    onsave: (next: AccountSettingsPreview) => {
      account = next;
    },
  }}
>
  {#snippet children(onsettings: (opener: HTMLElement) => void)}
    {@render shell({
      account:
        user && account ? { ...user, username: account.username } : undefined,
      onsettings,
    })}
  {/snippet}
</WorkspaceSettings>
