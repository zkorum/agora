<script lang="ts">
  import type { Snippet } from "svelte";

  import type { Locale } from "#lib/paraglide/runtime.js";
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
  let locale = $derived<Locale>(dir === "rtl" ? "ar" : "en");
</script>

<WorkspaceSettings
  {dir}
  {locale}
  onLocaleChange={(next: Locale) => (locale = next)}
  deletion={undefined}
>
  {#snippet children(onsettings: (opener: HTMLElement) => void)}
    {@render shell({
      account: user,
      onsettings,
    })}
  {/snippet}
</WorkspaceSettings>
