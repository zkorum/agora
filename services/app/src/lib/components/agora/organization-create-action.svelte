<script lang="ts">
  import { tick } from "svelte";

  import { readPendingOrganizationCreation } from "#lib/api/organization-creation.js";
  import * as m from "#lib/paraglide/messages.js";
  import WorkspaceCreateButton from "$ui/agora/workspace-create-button.svelte";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";

  import OrganizationCreateDialog from "./organization-create-dialog.svelte";

  let {
    userId,
    toolbar = false,
    disabled = false,
    oncreated,
  }: {
    userId: string;
    toolbar?: boolean;
    disabled?: boolean;
    oncreated: (organizationSlugId: string) => void;
  } = $props();

  let open = $state(false);
  let pending = $state<string>();
  let created = $state(false);
  let opener = $state.raw<HTMLButtonElement | null>(null);

  function start() {
    pending ??= readPendingOrganizationCreation(userId);
    created = false;
    open = true;
  }

  async function close() {
    open = false;
    await tick();
    opener?.focus();
  }
</script>

<div class={toolbar ? "contents" : "flex flex-wrap items-center gap-3"}>
  {#if toolbar}
    <WorkspaceCreateButton
      label={m.org_create()}
      floatingOnMobile
      bind:ref={opener}
      {disabled}
      onclick={start}
    />
  {:else}
    <Button
      size="control"
      variant="neutral"
      class="max-w-full whitespace-normal"
      bind:ref={opener}
      {disabled}
      onclick={start}
    >
      <Icon name="plus" size={18} />
      {m.org_create()}
    </Button>
  {/if}
  {#if created}
    <p role="status" class={[toolbar && "w-full py-2 text-sm"]}>
      {m.org_creation_success()}
    </p>
  {/if}
</div>

{#if open}
  <OrganizationCreateDialog
    {userId}
    bind:pending
    bind:open={
      () => open,
      (next) => {
        if (!next) void close();
      }
    }
    oncreated={(organizationSlugId: string) => {
      created = true;
      void close();
      oncreated(organizationSlugId);
    }}
  />
{/if}
