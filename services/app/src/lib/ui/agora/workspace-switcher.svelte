<script
  lang="ts"
  generics="Item extends SelectItem & { href: string; disabled?: never }"
>
  import { DropdownMenu, Popover } from "bits-ui";
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import AnchoredPopupOverlay from "$ui/shared/anchored-popup-overlay.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import SearchableOptionList from "$ui/shared/searchable-option-list.svelte";
  import { shouldShowSelectionSearch } from "$ui/shared/selection.js";
  import { selectionClasses } from "$ui/shared/selection-classes.js";
  import type { SelectItem } from "$ui/shared/view-types.js";

  let {
    current,
    dir,
    heading,
    popupLabel = heading,
    triggerLabel,
    items,
    icon,
    itemDescription,
  }: {
    current: Item;
    dir: "ltr" | "rtl";
    heading: string;
    popupLabel?: string;
    triggerLabel: string;
    items: readonly Item[];
    icon: Snippet<[Item]>;
    itemDescription?: Snippet<[Item]>;
  } = $props();

  const identityClass =
    "inline-flex max-w-89.5 items-center gap-1.5 text-sm max-md:[--conversation-icon-padding:3px] md:gap-2 md:text-base/6 @max-[27em]/workspace-header:gap-0.5";
  const itemClass =
    "group/project flex w-full items-center gap-3 rounded-[9px] p-2.5 text-start text-sm/5 text-ink-dark no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-light [@media(max-height:360px)]:py-1";
  const searchable = $derived(shouldShowSelectionSearch(items.length));
  // Menus reserve printable keys for typeahead. Use a dialog with native
  // links instead when the list includes a search input.
  const Popup = $derived(searchable ? Popover : DropdownMenu);
  let open = $state(false);
  let trigger = $state.raw<HTMLButtonElement | null>(null);

  function followLink() {
    // Let the workspace snapshot (and any dirty editor) remember a visible
    // opener, not a link in the about-to-close portal.
    open = false;
    trigger?.focus({ preventScroll: true });
  }

  function preserveModifiedLink(event: MouseEvent | KeyboardEvent) {
    if (event instanceof KeyboardEvent && event.key !== "Enter") return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      event.stopPropagation();
  }
</script>

{#snippet identity()}
  {@render icon(current)}
  <bdi class="min-w-0 truncate">{current.label}</bdi>
{/snippet}

{#snippet row(item: Item)}
  <span aria-hidden="true">{@render icon(item)}</span>
  <span class="grid min-w-0 flex-1 grid-cols-1 justify-items-start gap-0.5">
    <bdi class="max-w-full truncate" title={item.label}>{item.label}</bdi>
    {#if itemDescription}
      {@render itemDescription(item)}
    {:else if item.description}
      <span class="text-xs wrap-anywhere text-ink-light"
        >{item.description}</span
      >
    {/if}
  </span>
  {#if item.value === current.value}<Icon name="check" size={16} />{/if}
{/snippet}

{#if items.length <= 1}
  <span class={[identityClass, "min-w-0"]} title={current.label}
    >{@render identity()}</span
  >
{:else}
  <Popup.Root {...searchable ? {} : { dir }} bind:open>
    <Popup.Trigger
      bind:ref={trigger}
      class={[
        identityClass,
        `
          min-h-[44px] min-w-[44px] cursor-pointer rounded-[9px] border
          border-transparent bg-transparent px-1 text-start font-normal
          transition-colors
          hover:border-sky-lighter hover:bg-sky-lighter
          focus-visible:outline-2 focus-visible:outline-offset-2
          focus-visible:outline-primary-base
          aria-expanded:border-sky-lighter aria-expanded:bg-sky-lighter
          motion-reduce:transition-none
          md:min-h-10 md:px-2
        `,
      ]}
      aria-label={triggerLabel}
      title={triggerLabel}
    >
      {@render identity()}
      <Icon name="chevron" size={16} />
    </Popup.Trigger>
    <Popup.Portal>
      <AnchoredPopupOverlay
        {open}
        anchor={trigger}
        kind={searchable ? "popover" : "menu"}
      />
      <Popup.Content
        {dir}
        align="start"
        sideOffset={8}
        collisionPadding={12}
        aria-label={popupLabel}
        class={[
          selectionClasses.boundedPopup,
          searchable
            ? `
              [--selection-available-height:var(--bits-popover-content-available-height)]
            `
            : `
              [--selection-available-height:var(--bits-menu-content-available-height)]
            `,
          `
            z-80 w-107.5 max-w-[calc(100vw-24px)] overflow-y-auto
            overscroll-contain rounded-[14px] border border-sky-lighter
            bg-sky-white p-1.5 text-ink-dark shadow-lg outline-none
          `,
        ]}
      >
        <div
          class="
            shrink-0 truncate px-2.5 pt-2 pb-2.5 text-xs text-ink-light
            [@media(max-height:360px)]:py-0.5
          "
          title={heading}
        >
          <bdi>{heading}</bdi>
        </div>
        {#if searchable}
          <SearchableOptionList
            {items}
            mode="inline"
            label={m.selector_search()}
          >
            {#snippet option(item: Item)}
              {#if item.value === current.value}
                <span
                  aria-current="page"
                  class={[itemClass, "bg-primary-lightest"]}
                >
                  {@render row(item)}
                </span>
              {:else}
                <a
                  href={item.href}
                  class={[itemClass, "hover:bg-sky-lightest"]}
                  onclickcapture={preserveModifiedLink}
                  onclick={followLink}
                >
                  {@render row(item)}
                </a>
              {/if}
            {/snippet}
          </SearchableOptionList>
        {:else}
          <DropdownMenu.Group
            aria-label={heading}
            class="min-h-11 overflow-y-auto overscroll-contain"
          >
            {#each items as item (item.value)}
              {#if item.value === current.value}
                <DropdownMenu.Item
                  aria-current="page"
                  textValue={item.label}
                  class={[itemClass, "bg-primary-lightest"]}
                >
                  {@render row(item)}
                </DropdownMenu.Item>
              {:else}
                <DropdownMenu.Item
                  textValue={item.label}
                  onSelect={followLink}
                  class={[itemClass, "data-highlighted:bg-sky-lightest"]}
                >
                  {#snippet child({ props })}
                    <a
                      {...props}
                      href={item.href}
                      onclickcapture={preserveModifiedLink}
                      onkeydowncapture={preserveModifiedLink}
                      >{@render row(item)}</a
                    >
                  {/snippet}
                </DropdownMenu.Item>
              {/if}
            {/each}
          </DropdownMenu.Group>
        {/if}
      </Popup.Content>
    </Popup.Portal>
  </Popup.Root>
{/if}
