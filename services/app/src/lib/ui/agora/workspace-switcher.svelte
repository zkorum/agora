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
    visibleTitle,
    dir,
    heading,
    popupLabel = heading,
    triggerLabel,
    items,
    icon,
  }: {
    current: Item;
    visibleTitle: string | undefined;
    dir: "ltr" | "rtl";
    heading: string;
    popupLabel?: string;
    triggerLabel: string;
    items: readonly Item[];
    icon: Snippet<[Item]>;
  } = $props();
  const itemClass =
    "flex w-full items-center gap-3 rounded-[9px] p-2.5 text-start text-sm/5 text-ink-dark no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-light [@media(max-height:360px)]:py-1";

  const searchable = $derived(shouldShowSelectionSearch(items.length));
  // A menu owns printable keys for typeahead. A search field and normal links
  // belong in a dialog instead; Bits supplies the matching trigger and focus behavior.
  const Popup = $derived(searchable ? Popover : DropdownMenu);
  let open = $state(false);
  let trigger = $state<HTMLButtonElement | null>(null);
</script>

{#snippet identity()}
  {@render icon(current)}
  {#if visibleTitle}
    <span class="max-w-70 min-w-0 truncate" dir="auto">{visibleTitle}</span>
  {/if}
{/snippet}

{#snippet row(item: Item)}
  {@render icon(item)}
  <span class="grid min-w-0 flex-1 justify-items-start gap-0.5">
    <span dir="auto" class="max-w-full truncate" title={item.label}
      >{item.label}</span
    >
    {#if item.description}
      <span aria-hidden="true" class="text-xs text-ink-light"
        >{item.description}</span
      >
    {/if}
  </span>
  {#if item.value === current.value}<Icon name="check" size={16} />{/if}
{/snippet}

{#if items.length <= 1}
  {#if visibleTitle}
    <span
      class="
        inline-flex min-w-0 items-center gap-1.5 text-sm
        max-md:[--conversation-icon-padding:3px]
        md:gap-3 md:text-base/6
      "
      title={visibleTitle}
    >
      {@render identity()}
    </span>
  {/if}
{:else}
  <Popup.Root {...searchable ? {} : { dir }} bind:open>
    <Popup.Trigger
      bind:ref={trigger}
      class={[
        visibleTitle ? "min-w-0" : "shrink-0",
        `
          group inline-flex min-h-10 max-w-89.5 cursor-pointer items-center
          gap-1 rounded-[9px] border border-transparent bg-transparent px-1
          py-1.75 text-start text-sm font-normal transition-colors
          hover:border-sky-lighter hover:bg-sky-lighter
          focus-visible:outline-2 focus-visible:outline-offset-2
          focus-visible:outline-primary-base
          aria-expanded:border-sky-lighter aria-expanded:bg-sky-lighter
          motion-reduce:transition-none
          max-md:[--conversation-icon-padding:3px]
          md:px-2 md:text-base/6
        `,
      ]}
      aria-label={triggerLabel}
      title={triggerLabel}
    >
      {@render identity()}
      <span
        class={[
          `
            inline-flex shrink-0 transition-opacity
            group-hover:opacity-100
            group-focus-visible:opacity-100
            group-aria-expanded:opacity-100
            motion-reduce:transition-none
          `,
          visibleTitle && "md:pointer-fine:opacity-0",
        ]}><Icon name="chevron" size={16} /></span
      >
    </Popup.Trigger>
    <Popup.Portal>
      <AnchoredPopupOverlay
        {open}
        anchor={trigger}
        kind={searchable ? "popover" : "menu"}
      />
      <!-- Only the results normally scroll. If collision space cannot fit the
           controls plus one result, the panel itself must remain scrollable. -->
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
                  onclick={() => (open = false)}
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
                  class={[itemClass, "bg-primary-lightest"]}
                >
                  {@render row(item)}
                </DropdownMenu.Item>
              {:else}
                <DropdownMenu.Item
                  class={[itemClass, "data-highlighted:bg-sky-lightest"]}
                >
                  {#snippet child({ props })}
                    <a {...props} href={item.href}>{@render row(item)}</a>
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
