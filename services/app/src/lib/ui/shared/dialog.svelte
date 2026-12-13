<script lang="ts">
  import { Dialog } from "bits-ui";
  import { tick } from "svelte";
  import { MediaQuery } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";

  import { bottomSheetDrag } from "./bottom-sheet-drag.js";
  import Button from "./button.svelte";
  import DialogBackButton from "./dialog-back-button.svelte";
  import { type DialogHelpPage, provideDialogHelp } from "./dialog-help.js";
  import Icon from "./icon.svelte";
  import { desktopMediaQueries } from "./responsive.js";
  import type { DialogProps } from "./view-types.js";

  let {
    title,
    headerSummary,
    description,
    open = $bindable(false),
    children,
    footer,
    footerInset,
    wide = false,
    dir,
    rootProps = {},
    contentProps = {},
    contentRef = $bindable(null),
    variant,
    headingRole,
    closeLabel = "Close dialog",
    closeDisabled = false,
    backAction,
  }: DialogProps = $props();
  // A contextual guide is a page of the nearest dialog, not a second focus
  // scope. Keep its caller mounted, including form state and scroll position.
  let editorBody: HTMLDivElement | undefined;
  let helpVisit = $state.raw<{
    page: DialogHelpPage;
    width: number;
    height: number;
  }>();
  const activeHelp = $derived(helpVisit?.page);
  let helpBack = $state.raw<HTMLElement | null>(null);

  function rememberBody(node: HTMLDivElement) {
    editorBody = node;
    return () => {
      editorBody = undefined;
    };
  }

  async function focusHelp(page: DialogHelpPage) {
    await tick();
    if (activeHelp === page) helpBack?.focus();
  }

  provideDialogHelp((page) => {
    helpVisit = {
      page,
      width: editorBody?.offsetWidth ?? 0,
      height: editorBody?.offsetHeight ?? 0,
    };
    void focusHelp(page);
    return () => {
      helpVisit = undefined;
    };
  });

  function requestOpen(next: boolean) {
    if (!next && activeHelp) {
      activeHelp.dismiss();
      return;
    }
    open = next;
    rootProps.onOpenChange?.(next);
  }

  const settings = $derived(variant === "settings");
  const auth = $derived(variant === "auth");
  const help = $derived(variant === "help");
  const preview = $derived(variant === "preview");
  const frame = $derived(typeof variant === "object" ? variant : undefined);
  const composer = $derived(variant === "composer");
  const survey = $derived(variant === "survey");
  const reader = $derived(variant === "reader");
  const participantAction = $derived(variant === "participant-action");
  const menu = $derived(variant === "participant-menu");
  const headingClasses = {
    standard: "text-title-sm",
    compact: "text-lg tracking-ui",
    confirmation: "text-xl tracking-ui",
  };
  const effectiveHeadingRole = $derived(
    headingRole ??
      (participantAction || composer || preview ? "compact" : "standard"),
  );
  // Settings and wide authoring forms need the whole phone screen. Wide help
  // is still a sheet; the two preview variants own their frame.
  const fullScreen = $derived(settings || variant === "editor");
  const sheet = $derived(!fullScreen && !preview && !frame);
  const participantSheet = $derived(
    composer || survey || participantAction || menu,
  );
  const desktop = new MediaQuery(desktopMediaQueries.md);
  const mobileSheet = $derived(sheet && !desktop.current);
  const scrollTitle = $derived(
    mobileSheet && auth && !activeHelp && !!children,
  );
  const headerClasses = $derived([
    "flex shrink-0 items-center justify-between",
    frame &&
      `
        flex-wrap gap-y-3 border-b border-sky-lighter bg-sky-white px-3 py-2
        md:px-6
      `,
    preview ? "gap-2 border-b border-sky-lighter pb-2" : "gap-x-3",
    (sheet || activeHelp) && "max-md:flex-wrap",
    activeHelp && "max-md:gap-y-1",
    auth && "mb-6 border-b border-sky-lighter pb-4",
  ]);
  const actionFooter = $derived(
    Boolean(footer) &&
      (!variant || help || variant === "editor") &&
      footerInset === "action",
  );
  // A virtual keyboard can pan and shrink the visual viewport without
  // resizing the layout viewport (or dvh).
  function fitVisibleViewport(dialog: HTMLElement) {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      dialog.style.setProperty("--dialog-top", `${viewport.offsetTop}px`);
      dialog.style.setProperty("--dialog-height", `${viewport.height}px`);
      dialog.style.setProperty(
        "--dialog-bottom",
        `${Math.max(0, window.innerHeight - viewport.offsetTop - viewport.height)}px`,
      );
    };
    const resize = () => {
      update();
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && dialog.contains(focused)) {
        focused.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    };
    update();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", update);
    };
  }
</script>

{#snippet heading()}
  <div class={mobileSheet ? headerClasses : "contents"}>
    {#if activeHelp}
      {#if activeHelp.back}
        {@render activeHelp.back()}
      {:else}
        <DialogBackButton
          label={title}
          iconOnly={!desktop.current && fullScreen}
          bind:ref={helpBack}
          onclick={activeHelp.dismiss}
        />
      {/if}
    {:else if backAction}
      {@render backAction()}
    {/if}
    <Dialog.Title
      class={!activeHelp && (headerSummary || frame)
        ? "sr-only"
        : [
            "min-w-0 font-semibold wrap-anywhere text-ink-dark",
            activeHelp && "max-md:order-last max-md:w-full",
            menu && "max-md:sr-only",
            headingClasses[effectiveHeadingRole],
            (auth || (survey && backAction)) && "flex-1",
          ]}>{activeHelp?.title ?? title}</Dialog.Title
    >
    {#if !activeHelp && !frame}{@render headerSummary?.()}{/if}
  </div>
{/snippet}

<Dialog.Root
  onOpenChangeComplete={rootProps.onOpenChangeComplete}
  bind:open={() => open, requestOpen}
>
  <Dialog.Portal>
    <Dialog.Overlay
      class={[
        `
          fixed inset-0 z-[calc(90+2*var(--bits-dialog-depth,0))]
          bg-overlay-soft
        `,
        sheet &&
          `
            max-md:motion-safe:data-[state=closed]:animate-[fade-out_180ms_ease-in_both]
            max-md:motion-safe:data-[state=open]:animate-[fade-in_180ms_ease-out]
          `,
      ]}
    />
    <Dialog.Content
      {...contentProps}
      {@attach fitVisibleViewport}
      bind:ref={contentRef}
      inert={!open || contentProps.inert}
      escapeKeydownBehavior={closeDisabled && !activeHelp
        ? "ignore"
        : contentProps.escapeKeydownBehavior}
      interactOutsideBehavior={closeDisabled
        ? "ignore"
        : contentProps.interactOutsideBehavior}
      {dir}
      class={[
        `
          fixed inset-x-0 bottom-(--dialog-bottom,0px)
          z-[calc(91+2*var(--bits-dialog-depth,0))] mx-auto flex w-full flex-col
          overflow-y-auto overscroll-contain border border-sky-lighter font-sans
          text-sm/normal text-ink-dark shadow-[0_16px_64px_#211a3326]
          md:top-(--dialog-top,0px) md:my-auto
        `,
        !sheet && "max-h-(--dialog-height,100dvh)",
        sheet &&
          (reader
            ? `
              [--sheet-limit:min(34rem,var(--dialog-height,100dvh)*0.8)]
              md:max-h-(--sheet-limit)
            `
            : "max-md:[--sheet-limit:calc(var(--dialog-height,100dvh)*0.9)]"),
        sheet &&
          `
            h-fit
            max-md:max-h-[min(var(--sheet-limit),var(--dialog-height,100dvh)-env(safe-area-inset-top))]
            max-md:translate-y-(--sheet-drag-y,0px) max-md:scroll-pt-[44px]
            max-md:rounded-t-2xl
            max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))]
            max-md:data-sheet-dragging:transition-none
            max-md:motion-safe:transition-[translate]
            max-md:motion-safe:data-[state=closed]:animate-[slide-out-to-bottom_180ms_ease-in_both]
            max-md:motion-safe:data-[state=open]:animate-[slide-in-from-bottom_180ms_ease-out]
          `,
        !frame && (help || preview ? "max-md:px-3" : "max-md:px-4"),
        fullScreen &&
          `
            max-md:h-(--dialog-height,100dvh) max-md:rounded-none
            max-md:pt-[max(1rem,env(safe-area-inset-top))]
            max-md:pb-[max(1rem,env(safe-area-inset-bottom))]
          `,
        frame && "h-(--dialog-height,100dvh) bg-sky-off-white",
        preview &&
          `
            h-(--dialog-height,100dvh) bg-sky-white
            pt-[max(0.5rem,env(safe-area-inset-top))]
            md:h-fit md:max-h-[calc(var(--dialog-height,100dvh)-2rem)]
            md:w-[min(48rem,calc(100vw-2rem))] md:rounded-2xl md:px-6 md:pt-4
          `,
        (participantAction || menu) &&
          `
            bg-sky-white
            md:max-h-[calc(var(--dialog-height,100dvh)-2rem)]
            md:max-w-[min(28rem,calc(100vw-2rem))] md:rounded-2xl md:p-6
          `,
        survey &&
          `
            bg-sky-white
            md:max-h-[min(55rem,calc(var(--dialog-height,100dvh)-2rem))]
            md:max-w-[min(64rem,calc(100vw-2rem))] md:rounded-xl md:p-8
          `,
        composer &&
          `
            bg-sky-lightest [--composer-height:var(--dialog-height,100dvh)]
            [--composer-writing-height:clamp(7rem,calc(var(--composer-height)-14rem),19rem)]
            md:max-h-[calc(var(--dialog-height,100dvh)-1rem)]
            md:max-w-[min(40rem,calc(100vw-2rem))] md:rounded-2xl md:px-6
            md:pt-5 md:pb-4
          `,
        !participantSheet &&
          !preview &&
          !frame && [
            "md:max-w-[calc(100vw-32px)]",
            !reader && "md:max-h-[calc(var(--dialog-height,100dvh)-32px)]",
            settings || wide ? "md:w-5xl" : "md:w-[594px]",
            auth || reader ? "bg-sky-white" : "bg-sky-lightest",
            settings
              ? "md:h-[800px] md:rounded-xl md:px-8 md:pt-8 md:pb-4"
              : auth
                ? "md:rounded-xl md:p-8"
                : [
                    "md:h-fit md:rounded-2xl md:px-7 md:pt-7",
                    actionFooter ? "md:pb-4" : "md:pb-7",
                  ],
            settings && footer && "max-sm:pb-0",
          ],
        contentProps.class,
      ]}
    >
      <!-- Let the close row stick to the sheet, not just the title, if a
           short viewport forces the whole dialog to scroll. -->
      <header class={mobileSheet ? "contents bg-inherit" : headerClasses}>
        {#if !scrollTitle}{@render heading()}{/if}
        {#if frame}
          {@render frame.toolbar()}
          <Dialog.Close disabled={closeDisabled}>
            {#snippet child({ props })}
              <Button
                {...props}
                variant="solid"
                size="control"
                class="
                  ms-auto min-h-11 max-w-full wrap-anywhere whitespace-normal
                ">{@render frame.exit()}</Button
              >
            {/snippet}
          </Dialog.Close>
        {:else}
          <!-- Keep the same focus target across rotation and breakpoint changes. -->
          <div
            class={mobileSheet
              ? "sticky top-0 z-10 order-first shrink-0 bg-inherit"
              : "contents"}
          >
            <Dialog.Close
              {@attach mobileSheet ? bottomSheetDrag : undefined}
              type="button"
              class={[
                `
                  grid shrink-0 cursor-pointer place-items-center rounded-lg
                  text-ink-light
                  focus-visible:outline-3 focus-visible:outline-primary-base
                  disabled:cursor-not-allowed disabled:opacity-60
                  md:size-9.5
                `,
                mobileSheet
                  ? `
                    ms-auto size-[44px] touch-none select-none
                    hover:bg-sky-lighter
                    focus-visible:-outline-offset-3
                  `
                  : `
                    size-11 border border-sky-lighter bg-sky-white
                    hover:bg-sky-lighter
                    focus-visible:outline-offset-2
                  `,
              ]}
              aria-label={activeHelp ? m.workspace_dialog_close() : closeLabel}
              disabled={closeDisabled}
            >
              {#if mobileSheet}
                <!-- The sticky row positions this second hit area. The gap
                     between it and the icon stays outside the button. -->
                <span
                  aria-hidden="true"
                  class="
                    absolute inset-0 mx-auto grid w-[80px] cursor-grab
                    place-items-center
                    active:cursor-grabbing
                    [button:disabled_&]:cursor-not-allowed
                  "
                >
                  <span class="h-[4px] w-[40px] rounded-full bg-sky-base"
                  ></span>
                </span>
              {/if}
              <Icon name="close" size={20} />
            </Dialog.Close>
          </div>
        {/if}
      </header>
      {#if !activeHelp && description && !help && !reader}
        <Dialog.Description
          class={settings
            ? "sr-only"
            : [
                "mt-2 shrink-0 wrap-anywhere text-ink-light",
                children && "mb-5",
              ]}>{description}</Dialog.Description
        >
      {/if}
      {#if children !== undefined || ((help || reader) && description)}
        <div
          data-dialog-scroll-body
          {@attach rememberBody}
          onfocusin={scrollTitle
            ? (event) => {
                if (event.target instanceof HTMLElement)
                  event.target.scrollIntoView({
                    block: "nearest",
                    inline: "nearest",
                  });
              }
            : undefined}
          inert={!!activeHelp}
          style:--editor-width={helpVisit && `${helpVisit.width}px`}
          style:--editor-height={helpVisit && `${helpVisit.height}px`}
          class={[
            // A hidden or resized form can lose both its own scroll position
            // and that of nested panels, such as project creation's fieldset.
            activeHelp &&
              `
                invisible absolute inset-0 h-(--editor-height) max-h-full
                w-(--editor-width) max-w-full
              `,
            // If header and actions alone fill the visible viewport, let the
            // dialog scroll too rather than collapsing its body to zero.
            "min-w-0",
            // Chain to the sheet (which contains overscroll) so a swipe
            // past the body can reach actions below a very short viewport.
            sheet && "max-md:overscroll-y-auto",
            frame
              ? "flex min-h-40 flex-1 flex-col overflow-hidden"
              : scrollTitle
                ? "min-h-0 overflow-auto"
                : settings
                  ? "mt-4 min-h-40 flex-1 overflow-auto"
                  : `
                    overflow-auto
                    not-empty:min-h-12
                  `,
            fullScreen && "max-md:flex-1",
            reader && "mt-3 scrollbar-gutter-stable overscroll-contain",
            // End spacing must scroll away, not lift the preview's sticky submit bar.
            preview &&
              `
                min-w-0 overscroll-contain pt-3
                after:block after:h-[max(0.75rem,env(safe-area-inset-bottom))]
              `,
            composer && "mt-2 overscroll-contain p-1",
            (survey || participantAction) && !description && "mt-2",
            (survey || participantAction) &&
              `
                overscroll-contain border-t border-sky-lighter px-1 py-4
                md:py-6
              `,
            help &&
              `
                -me-2 mt-3 min-w-0 scrollbar-gutter-stable overscroll-contain
                pe-2
                md:-me-3 md:mt-4 md:pe-3
              `,
          ]}
        >
          <!-- A wrapped auth title and a keyboard can otherwise leave less
               than one input's height for the form at larger text sizes. -->
          {#if scrollTitle}{@render heading()}{/if}
          {#if !activeHelp && (help || reader) && description}
            <Dialog.Description class="mb-4 wrap-anywhere text-ink-light">
              {description}
            </Dialog.Description>
          {/if}
          {@render children?.()}
        </div>
      {/if}
      {#if activeHelp}
        <div
          id={activeHelp.id}
          data-dialog-scroll-body
          class={[
            `
              mt-3 min-h-12 min-w-0 scrollbar-gutter-stable overflow-auto
              overscroll-contain p-1
            `,
            settings && "flex-1",
            fullScreen && "max-md:flex-1",
            sheet && "max-md:overscroll-y-auto",
          ]}
        >
          {#if activeHelp.description}
            <!-- The editor can visually hide its description via contentProps.
                 A guide's introduction is part of the visible instructions. -->
            <div class="mb-4 wrap-anywhere text-ink-light">
              <Dialog.Description class="[&&&]:not-sr-only">
                {activeHelp.description}
              </Dialog.Description>
            </div>
          {/if}
          {@render activeHelp.body()}
        </div>
        {#if activeHelp.footer}
          <footer
            class="
              mt-3 flex shrink-0 justify-end border-t border-sky-lighter pt-3
              pb-[env(safe-area-inset-bottom)]
            "
          >
            {@render activeHelp.footer()}
          </footer>
        {/if}
      {/if}
      {#if footer}<footer
          hidden={!!activeHelp}
          class={[
            "flex shrink-0 flex-wrap justify-end",
            settings
              ? `
                gap-3 pt-4
                max-sm:-mx-4 max-sm:border-t max-sm:border-sky-lighter
                max-sm:bg-sky-white max-sm:px-4
                max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]
                max-sm:shadow-[0_-2px_2.5px_rgba(0,0,0,0.05)]
              `
              : participantSheet
                ? "mt-2 gap-2 border-t border-sky-lighter pt-3"
                : "mt-5 gap-2.5 border-t border-sky-lighter pt-5",
            actionFooter && "md:px-1",
            participantSheet && "[&_button]:min-h-11",
            help && "max-md:mt-2 max-md:pt-2",
            `
              [&_button]:max-w-full [&_button]:min-w-0 [&_button]:wrap-anywhere
              [&_button]:whitespace-normal
              max-md:[&_button]:h-auto max-md:[&_button]:min-h-11
            `,
          ]}
        >
          {@render footer()}
        </footer>{/if}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
