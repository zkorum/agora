<script lang="ts">
  import { DropdownMenu } from "bits-ui";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import AnchoredPopupOverlay from "$ui/shared/anchored-popup-overlay.svelte";

  let {
    name,
    onselect,
    disabled = false,
  }: {
    name: string;
    onselect: () => void;
    disabled?: boolean;
  } = $props();
  let open = $state(false);
  let trigger = $state.raw<HTMLButtonElement | null>(null);
  let selectedLink: HTMLAnchorElement | null | undefined;

  function makeDefault() {
    // The trigger disappears on selection; return focus to this membership.
    selectedLink = trigger?.closest("tr, li")?.querySelector("a[href]");
    onselect();
  }
</script>

<DropdownMenu.Root bind:open dir={getTextDirection()}>
  <DropdownMenu.Trigger
    bind:ref={trigger}
    {disabled}
    aria-label={m.org_actions({ name })}
    class="
      relative z-1 grid size-11 shrink-0 cursor-pointer place-items-center
      rounded-lg text-ink-light
      hover:bg-sky-lighter
      focus-visible:outline-2 focus-visible:outline-primary-base
    "
  >
    <span aria-hidden="true" class="icon-[lucide--ellipsis] size-5"></span>
  </DropdownMenu.Trigger>
  <DropdownMenu.Portal>
    <AnchoredPopupOverlay {open} anchor={trigger} kind="menu" />
    <DropdownMenu.Content
      dir={getTextDirection()}
      align="end"
      sideOffset={4}
      collisionPadding={8}
      onCloseAutoFocus={(event) => {
        if (selectedLink?.isConnected) {
          event.preventDefault();
          selectedLink.focus();
        }
      }}
      class="
        z-80 max-w-[calc(100vw-16px)] rounded-xl border border-sky-lighter
        bg-sky-white p-1 text-sm text-ink-dark shadow-md
      "
    >
      <DropdownMenu.Item
        class="
          flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 py-2
          data-highlighted:bg-sky-lightest data-highlighted:outline-none
        "
        onSelect={makeDefault}
      >
        <span aria-hidden="true" class="icon-[lucide--star] size-4 shrink-0"
        ></span>
        {m.org_make_default()}
      </DropdownMenu.Item>
    </DropdownMenu.Content>
  </DropdownMenu.Portal>
</DropdownMenu.Root>
