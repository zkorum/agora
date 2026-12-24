<script lang="ts" generics="Item extends SelectItem">
  import { Combobox } from "bits-ui";
  import { type Snippet, tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { formatAmount } from "$logic/shared/format-amount.js";

  import AnchoredPopupOverlay from "./anchored-popup-overlay.svelte";
  import Button from "./button.svelte";
  import Icon from "./icon.svelte";
  import SearchableOptionList from "./searchable-option-list.svelte";
  import {
    type ComboboxProps,
    findSelectionItem,
    getSelectionItems,
    resolveMultipleSelectionChange,
    resolveSingleSelectionChange,
  } from "./selection.js";
  import { selectionClasses } from "./selection-classes.js";
  import SelectionOption from "./selection-option.svelte";
  import SelectionSurface from "./selection-surface.svelte";
  import type { SelectItem } from "./view-types.js";

  let {
    value = $bindable(),
    open = $bindable(false),
    inputRef = $bindable(null),
    triggerRef = $bindable(null),
    contentRef = $bindable(null),
    ...props
  }: ComboboxProps<Item> & {
    paging?: {
      busy: boolean;
      error: string | undefined;
      load: () => void;
    };
  } = $props();

  const uid = $props.id();
  const pageActionId = `${uid}-load`;
  const selectionKey = $derived(JSON.stringify(value));
  // Tracking selection contents resets draft overrides, including on undo, without copying state in an effect.
  let searchDraft: { selection: string | undefined; text?: string } = $derived({
    selection: selectionKey,
  });
  let controlRef = $state<HTMLDivElement | undefined>();
  const variant = $derived(props.variant ?? "field");
  const disabled = $derived(props.disabled ?? false);
  const selectionDisabled = $derived(disabled || props.status !== undefined);
  const loadingLabel = $derived(props.loadingLabel ?? m.selector_loading());
  const inputProps = $derived(props.inputProps ?? {});
  const triggerProps = $derived(props.triggerProps ?? {});
  const contentProps = $derived(props.contentProps ?? {});
  const rootProps = $derived(props.rootProps ?? {});
  const id = $derived(inputProps.id ?? uid);
  const dir = $derived(props.dir ?? contentProps.dir ?? "ltr");
  const items = $derived([...props.items]);
  const pinned = $derived(props.pinLast ? items.at(-1) : undefined);
  const searchable = $derived(pinned ? items.slice(0, -1) : items);
  const rootItems = $derived(
    items.map((item) => ({
      value: item.value,
      label: item.label,
      disabled: selectionDisabled || item.disabled === true,
    })),
  );
  const singleValue = $derived(typeof value === "string" ? value : undefined);
  const multipleValue = $derived(Array.isArray(value) ? value : []);
  const selectedItem = $derived(
    findSelectionItem({ items, value: singleValue }),
  );
  const selectedItems = $derived(
    props.type === "multiple"
      ? getSelectionItems({ items, values: multipleValue })
      : selectedItem
        ? [selectedItem]
        : [],
  );
  const query = $derived(open ? searchDraft.text : undefined);
  const inputValue = $derived(
    query ?? (props.type === "single" ? (selectedItem?.label ?? "") : ""),
  );
  const describedby = $derived(
    [
      inputProps["aria-describedby"],
      props.hint ? `${id}-hint` : undefined,
      props.error ? `${id}-error` : undefined,
    ]
      .filter(Boolean)
      .join(" ") || undefined,
  );

  function commitSingle(next: Item["value"] | undefined): void {
    if (props.type !== "single" || selectionDisabled) return;
    value = next;
    searchDraft = { selection: selectionKey };
    props.onValueChange?.(next);
  }

  function commitMultiple(next: Item["value"][]): void {
    if (props.type !== "multiple" || selectionDisabled) return;
    value = next;
    searchDraft = { selection: selectionKey };
    props.onValueChange?.(next);
  }

  function changeSingle(next: string): void {
    const result = resolveSingleSelectionChange({
      items,
      previous: singleValue,
      value: next,
    });
    if (result.accepted) commitSingle(result.value);
  }

  function changeMultiple(next: string[]): void {
    const result = resolveMultipleSelectionChange({
      items,
      previous: multipleValue,
      values: next,
    });
    if (result.accepted) commitMultiple(result.value);
  }

  function removeSelection(removed: string): void {
    if (selectionDisabled || props.type !== "multiple") return;
    commitMultiple(multipleValue.filter((item) => item !== removed));
    inputRef?.focus({ preventScroll: true });
  }

  function changeOpen(next: boolean): void {
    open = next;
    if (!next) searchDraft = { selection: selectionKey };
    props.onOpenChange?.(next);
    if (next) selectCommittedLabel();
  }

  function selectCommittedLabel(): void {
    if (disabled || props.type !== "single" || searchDraft.text !== undefined)
      return;
    if (inputRef && inputRef instanceof HTMLInputElement) inputRef.select();
  }

  function focus(
    event: Parameters<NonNullable<Combobox.InputProps["onfocus"]>>[0],
  ): void {
    inputProps.onfocus?.(event);
    if (!event.defaultPrevented) selectCommittedLabel();
  }

  function search(
    event: Parameters<NonNullable<Combobox.InputProps["oninput"]>>[0],
  ): void {
    inputProps.oninput?.(event);
    if (event.defaultPrevented || disabled) return;
    searchDraft = {
      selection: selectionKey,
      text: event.currentTarget.value,
    };
    if (!open) changeOpen(true);
  }

  function activate(
    event: Parameters<NonNullable<Combobox.InputProps["onclick"]>>[0],
  ): void {
    inputProps.onclick?.(event);
    if (event.defaultPrevented || disabled) return;
    if (!open) changeOpen(true);
    selectCommittedLabel();
  }

  function clear(): void {
    if (selectionDisabled) return;
    if (props.type === "single") commitSingle(undefined);
    else commitMultiple([]);
    inputRef?.focus({ preventScroll: true });
  }

  function anchor(node: HTMLDivElement): () => void {
    controlRef = node;
    return () => {
      controlRef = undefined;
    };
  }

  function completeOpen(next: boolean): void {
    if (!next && !open) searchDraft = { selection: selectionKey };
    rootProps.onOpenChangeComplete?.(next);
  }

  function focusInput(): void {
    inputRef?.focus({ preventScroll: true });
  }

  function pageKey(
    event: Parameters<NonNullable<Combobox.InputProps["onkeydown"]>>[0],
  ) {
    inputProps.onkeydown?.(event);
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.key !== "Enter" ||
      !props.paging ||
      event.currentTarget.getAttribute("aria-activedescendant") !== pageActionId
    )
      return;
    event.preventDefault();
    if (!props.paging.busy) props.paging.load();
  }

  function observePage(marker: HTMLElement) {
    const observer = new IntersectionObserver(
      ([entry]) => {
        const page = props.paging;
        if (
          entry.isIntersecting &&
          marker.isConnected &&
          open &&
          page &&
          !page.busy &&
          !page.error
        )
          page.load();
      },
      { root: marker.parentElement, rootMargin: "0px 0px 96px" },
    );
    observer.observe(marker);
    return () => {
      observer.disconnect();
    };
  }

  $effect.pre(() => {
    if (
      !open ||
      !searchable.length ||
      inputRef?.getAttribute("aria-activedescendant") !== pageActionId
    )
      return;
    const last =
      document.getElementById(pageActionId)?.parentElement
        ?.previousElementSibling;
    if (last?.getAttribute("role") === "option") void highlightNextResult(last);
  });

  async function highlightNextResult(last: Element) {
    await tick();
    const next = last.nextElementSibling;
    if (last.isConnected && next?.getAttribute("role") === "option")
      next.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
  }
</script>

{#snippet control()}
  <SelectionSurface
    {id}
    {dir}
    {variant}
    disabled={selectionDisabled}
    label={props.label}
    required={rootProps.required}
    hint={props.hint}
    error={props.error}
    selected={props.type === "multiple" ? selectedItems : []}
    onRemove={props.type === "multiple" ? removeSelection : undefined}
  >
    {#if props.selectionLabel && selectedItems.length > 0}
      {@render props.selectionLabel(selectedItems)}
    {/if}
    <div
      {@attach anchor}
      class={[
        selectionClasses.control,
        `
          focus-within:border-primary-base focus-within:ring-2
          focus-within:ring-primary-light focus-within:outline-hidden
        `,
        variant === "field"
          ? selectionClasses.fieldControl
          : selectionClasses.compactControl,
        props.triggerClass,
      ]}
      data-disabled={disabled ? "" : undefined}
      aria-invalid={props.error ? "true" : undefined}
    >
      {@render props.leading?.(selectedItem)}
      <Combobox.Input
        {...inputProps}
        {id}
        {dir}
        bind:ref={inputRef}
        aria-labelledby={inputProps["aria-labelledby"] ??
          (inputProps["aria-label"] || !props.label
            ? undefined
            : `${id}-label`)}
        class="
          w-full min-w-0 flex-1 cursor-text border-0 bg-transparent p-0
          text-inherit outline-none
          placeholder:text-sky-dark placeholder:opacity-100
        "
        placeholder={props.type === "multiple" && selectedItems.length > 0
          ? m.selector_selected_count({
              count: formatAmount(selectedItems.length),
            })
          : props.placeholder}
        aria-describedby={describedby}
        aria-invalid={props.error ? "true" : inputProps["aria-invalid"]}
        aria-required={inputProps["aria-required"] ?? rootProps.required}
        oninput={search}
        onkeydown={pageKey}
        onclick={activate}
        onfocus={focus}
      >
        {#snippet child({ props: inputAttributes })}
          {#if inputProps.child}
            {@render inputProps.child({
              props: { ...inputAttributes, value: inputValue },
            })}
          {:else}
            <!-- Bits writes the latest option label internally, including in multiple mode.
                 Keep the editable query separate while retaining its events, ARIA and ref attachment. -->
            <input {...inputAttributes} value={inputValue} />
          {/if}
        {/snippet}
      </Combobox.Input>
      {#if props.clearable && !rootProps.required && selectedItems.length > 0}
        <Button
          variant="unstyled"
          class={[selectionClasses.action, "pointer-coarse:-my-2.5"]}
          disabled={selectionDisabled}
          aria-label={m.selector_clear()}
          onclick={clear}><Icon name="close" size={16} /></Button
        >
      {/if}
      <Combobox.Trigger
        {...triggerProps}
        bind:ref={triggerRef}
        {dir}
        class={[selectionClasses.action, "pointer-coarse:-my-2.5"]}
        aria-label={triggerProps["aria-label"] ?? m.selector_search()}
        tabindex={triggerProps.tabindex ?? -1}
      >
        {#if props.indicator}{@render props.indicator()}{:else}<Icon
            name="chevron"
            size={16}
          />{/if}
      </Combobox.Trigger>
    </div>
  </SelectionSurface>
  {#if props.type === "multiple" && multipleValue.length === 0 && rootProps.required && rootProps.name}
    <!-- Bits 2.18 omits its named validation inputs for an empty multiple Combobox. -->
    <input
      class="sr-only"
      value=""
      required
      {disabled}
      tabindex="-1"
      aria-hidden="true"
      onfocus={focusInput}
      oninvalid={focusInput}
    />
  {/if}
  <Combobox.Portal {...props.portalProps}>
    <AnchoredPopupOverlay
      {open}
      anchor={controlRef}
      kind="combobox"
      layer="z-99"
    />
    <Combobox.Content
      {...contentProps}
      bind:ref={contentRef}
      {dir}
      customAnchor={contentProps.customAnchor ?? controlRef}
      align={contentProps.align ?? "start"}
      sideOffset={contentProps.sideOffset ?? 6}
      collisionPadding={contentProps.collisionPadding ?? 12}
      hideWhenDetached={contentProps.hideWhenDetached ?? true}
      class={[
        `
          [--selection-anchor-width:var(--bits-combobox-anchor-width)]
          [--selection-available-height:var(--bits-combobox-content-available-height)]
          [--selection-available-width:var(--bits-combobox-content-available-width)]
        `,
        selectionClasses.content,
        variant === "field"
          ? selectionClasses.fieldContent
          : selectionClasses.compactContent,
        props.contentClass,
      ]}
    >
      {#if props.status?.kind === "loading"}
        <p class={selectionClasses.status} role="status">
          {loadingLabel}
        </p>
      {:else if props.status?.kind === "error"}
        <p class={selectionClasses.status} role="alert">
          {props.status.message}
        </p>
      {:else}
        {#snippet option(item: Item)}
          {#snippet customLabel()}{@render props.itemLabel?.(item)}{/snippet}
          <Combobox.Item
            value={item.value}
            label={item.label}
            disabled={selectionDisabled || item.disabled}
            aria-disabled={selectionDisabled || item.disabled === true
              ? true
              : undefined}
            class={selectionClasses.option}
          >
            {#snippet children({ selected })}
              <SelectionOption
                label={item.label}
                description={item.description}
                {selected}
                children={props.itemLabel ? customLabel : undefined}
              />
            {/snippet}
          </Combobox.Item>
        {/snippet}
        <SearchableOptionList
          items={searchable}
          mode="external"
          noResultsLabel={props.noResultsLabel}
          query={query ?? ""}
          {option}
        >
          {#snippet viewport(options: Snippet, hasResults: boolean)}
            {#if pinned && !hasResults && !props.paging}
              {@render options()}
            {:else}
              <Combobox.Viewport class={selectionClasses.viewport}>
                {#if hasResults || !props.paging}
                  {@render options()}
                {/if}
                {#if props.paging}
                  {@const paging = props.paging}
                  {@const label = paging.busy
                    ? loadingLabel
                    : paging.error
                      ? m.auth_retry()
                      : m.selector_load_more()}
                  <div
                    {@attach !paging.busy && !paging.error
                      ? observePage
                      : undefined}
                  >
                    {#if paging.error}
                      <p role="alert" class={selectionClasses.status}
                        >{paging.error}</p
                      >
                    {/if}
                    {#key searchable.length}
                      <Combobox.Item
                        id={pageActionId}
                        value={pageActionId}
                        {label}
                        aria-label={label}
                        aria-disabled={paging.busy}
                        class={[
                          selectionClasses.option,
                          "justify-center font-medium text-primary-dark",
                        ]}
                        onpointerup={(event: PointerEvent) => {
                          event.preventDefault();
                        }}
                        onclick={() => {
                          if (!paging.busy) paging.load();
                        }}
                      >
                        <span role="status">{label}</span>
                      </Combobox.Item>
                    {/key}
                  </div>
                {/if}
              </Combobox.Viewport>
            {/if}
            {#if pinned}
              <div class="mt-1 shrink-0 border-t border-sky-lighter pt-1">
                {@render option(pinned)}
              </div>
            {/if}
          {/snippet}
        </SearchableOptionList>
      {/if}
    </Combobox.Content>
  </Combobox.Portal>
{/snippet}

{#if props.type === "single"}
  <Combobox.Root
    {...rootProps}
    type="single"
    items={rootItems}
    {inputValue}
    {disabled}
    allowDeselect={props.clearable === true && !rootProps.required}
    onOpenChangeComplete={completeOpen}
    bind:value={() => singleValue ?? "", changeSingle}
    bind:open={() => open, changeOpen}>{@render control()}</Combobox.Root
  >
{:else}
  <Combobox.Root
    {...rootProps}
    type="multiple"
    items={rootItems}
    {inputValue}
    {disabled}
    onOpenChangeComplete={completeOpen}
    bind:value={() => multipleValue, changeMultiple}
    bind:open={() => open, changeOpen}>{@render control()}</Combobox.Root
  >
{/if}
