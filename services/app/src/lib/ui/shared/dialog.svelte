<script lang="ts">
  import { Dialog } from "bits-ui";
  import { MediaQuery } from "svelte/reactivity";

  import { bottomSheetDrag } from "./bottom-sheet-drag.js";
  import Button from "./button.svelte";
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
  const settings = $derived(variant === "settings");
  const auth = $derived(variant === "auth");
  const help = $derived(variant === "help");
  const preview = $derived(variant === "preview");
  const activityPreview = $derived(variant === "activity-preview");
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
  const sheet = $derived(composer || survey || participantAction || menu);
  const desktop = new MediaQuery(desktopMediaQueries.md);
  const actionFooter = $derived(
    Boolean(footer) && (!variant || help) && footerInset === "action",
  );
  // A virtual keyboard can pan and shrink the visual viewport without
  // resizing the layout viewport (or dvh).
  function fitVisibleViewport(sheet: HTMLElement) {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      sheet.style.setProperty("--composer-top", `${viewport.offsetTop}px`);
      sheet.style.setProperty("--composer-height", `${viewport.height}px`);
      sheet.style.setProperty(
        "--composer-bottom",
        `${Math.max(0, window.innerHeight - viewport.offsetTop - viewport.height)}px`,
      );
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }
</script>

<Dialog.Root {...rootProps} bind:open>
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
      {@attach sheet ? fitVisibleViewport : undefined}
      bind:ref={contentRef}
      inert={((sheet || activityPreview) && !open) || contentProps.inert}
      {dir}
      class={[
        `
          fixed z-[calc(91+2*var(--bits-dialog-depth,0))] flex flex-col border
          border-sky-lighter font-sans text-sm/normal text-ink-dark
          shadow-[0_16px_64px_#211a3326]
        `,
        sheet
          ? [
              `
                inset-x-0 bottom-(--composer-bottom,0px) mx-auto h-fit
                max-h-(--composer-height,100dvh) w-full rounded-t-2xl px-4
                pb-[max(0.75rem,env(safe-area-inset-bottom))]
                max-md:translate-y-(--sheet-drag-y,0px)
                max-md:data-sheet-dragging:transition-none
                max-md:motion-safe:transition-[translate]
                max-md:motion-safe:data-[state=closed]:animate-[slide-out-to-bottom_180ms_ease-in_both]
                max-md:motion-safe:data-[state=open]:animate-[slide-in-from-bottom_180ms_ease-out]
                md:top-(--composer-top,0px) md:my-auto
              `,
              participantAction || menu
                ? `
                  bg-sky-white
                  md:max-h-[calc(var(--composer-height,100dvh)-2rem)]
                  md:max-w-[min(28rem,calc(100vw-2rem))] md:rounded-2xl md:p-6
                `
                : survey
                  ? `
                    bg-sky-white
                    md:max-h-[min(55rem,calc(var(--composer-height,100dvh)-2rem))]
                    md:max-w-[min(64rem,calc(100vw-2rem))] md:rounded-xl md:p-8
                  `
                  : `
                    bg-sky-lightest
                    [--composer-writing-height:clamp(7rem,calc(var(--composer-height,100dvh)-14rem),19rem)]
                    md:max-h-[calc(var(--composer-height,100dvh)-1rem)]
                    md:max-w-[min(40rem,calc(100vw-2rem))] md:rounded-2xl
                    md:px-6 md:pt-5 md:pb-4
                  `,
            ]
          : activityPreview
            ? "inset-0 h-dvh w-full bg-sky-off-white"
            : preview
              ? `
                inset-0 m-auto h-dvh w-full bg-sky-white px-3
                pt-[max(0.5rem,env(safe-area-inset-top))]
                md:h-fit md:max-h-[calc(100dvh-2rem)]
                md:w-[min(48rem,calc(100vw-2rem))] md:rounded-2xl md:px-6
                md:pt-4
              `
              : [
                  `
                    inset-0 m-auto max-h-[calc(100dvh-32px)]
                    max-w-[calc(100vw-32px)]
                  `,
                  help ? "max-md:px-3" : "max-md:px-4",
                  settings || wide ? "w-5xl" : "w-[594px]",
                  help &&
                    `
                      max-md:max-h-[calc(100dvh-1rem)]
                      max-md:max-w-[calc(100%-1rem)]
                    `,
                  auth || reader ? "bg-sky-white" : "bg-sky-lightest",
                  settings
                    ? `
                      h-[min(800px,calc(100dvh-32px))] rounded-xl px-8 pt-8
                      max-md:h-[calc(100dvh-16px)]
                      max-md:max-h-[calc(100dvh-16px)]
                      max-md:w-[calc(100vw-16px)]
                      max-md:max-w-[calc(100vw-16px)] max-md:pt-6
                    `
                    : auth
                      ? `
                        h-fit rounded-xl p-8
                        max-md:py-5
                      `
                      : [
                          "rounded-2xl px-7 pt-7",
                          reader ? "h-[min(34rem,80dvh)]" : "h-fit",
                        ],
                  !settings && !auth && (help ? "max-md:pt-2" : "max-md:pt-5"),
                  !auth &&
                    (settings || actionFooter
                      ? "pb-4"
                      : `
                        pb-7
                        max-md:pb-5
                      `),
                  settings && footer && "max-sm:overflow-clip max-sm:pb-0",
                ],
        contentProps.class,
      ]}
    >
      {#if sheet}
        <Dialog.Close
          {@attach desktop.current ? undefined : bottomSheetDrag}
          type="button"
          aria-label={closeLabel}
          disabled={closeDisabled}
          class="
            mx-auto grid h-11 w-20 shrink-0 cursor-grab touch-none
            place-items-center rounded-lg select-none
            focus-visible:outline-2 focus-visible:outline-primary-base
            active:cursor-grabbing
            disabled:cursor-not-allowed disabled:opacity-60
            md:hidden
          "
        >
          <span aria-hidden="true" class="h-1 w-10 rounded-full bg-sky-base"
          ></span>
        </Dialog.Close>
      {/if}
      <header
        class={[
          "flex shrink-0 items-center justify-between",
          activityPreview &&
            `
              flex-wrap border-b border-sky-lighter bg-sky-white px-3 py-2
              md:px-6
            `,
          preview ? "gap-2 border-b border-sky-lighter pb-2" : "gap-3",
          menu && "max-md:sr-only",
          auth && "mb-6 border-b border-sky-lighter pb-4",
        ]}
      >
        {#if backAction}{@render backAction()}{/if}
        <Dialog.Title
          class={headerSummary
            ? "sr-only"
            : [
                "min-w-0 font-semibold wrap-anywhere text-ink-dark",
                headingClasses[effectiveHeadingRole],
                (auth || (survey && backAction)) && "flex-1",
              ]}>{title}</Dialog.Title
        >
        {@render headerSummary?.()}
        {#if activityPreview}
          <Dialog.Close disabled={closeDisabled}>
            {#snippet child({ props })}
              <Button
                {...props}
                variant="solid"
                size="control"
                class="
                  ms-auto min-h-11 max-w-full wrap-anywhere whitespace-normal
                "><Icon name="eye" />{closeLabel}</Button
              >
            {/snippet}
          </Dialog.Close>
        {:else}
          <Dialog.Close
            type="button"
            class={[
              `
                grid size-11 shrink-0 cursor-pointer place-items-center
                rounded-lg border border-sky-lighter bg-sky-white text-ink-light
                hover:bg-sky-lighter
                focus-visible:outline-3 focus-visible:outline-offset-2
                focus-visible:outline-primary-base
                disabled:cursor-not-allowed disabled:opacity-60
                md:size-9.5
              `,
              sheet && "max-md:hidden",
            ]}
            aria-label={closeLabel}
            disabled={closeDisabled}
          >
            <Icon name="close" size={20} />
          </Dialog.Close>
        {/if}
      </header>
      {#if description && !help && !reader}
        <Dialog.Description
          class={settings
            ? "sr-only"
            : ["mt-2 text-ink-light", children && "mb-5"]}
          >{description}</Dialog.Description
        >
      {/if}
      {#if children !== undefined || ((help || reader) && description)}
        <div
          data-dialog-scroll-body
          class={[
            "min-h-0",
            activityPreview
              ? "flex flex-1 flex-col overflow-hidden"
              : settings
                ? "mt-4 flex-1 overflow-hidden"
                : "overflow-auto",
            reader && "mt-3 flex-1 scrollbar-gutter-stable overscroll-contain",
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
          {#if (help || reader) && description}
            <Dialog.Description class="mb-4 wrap-anywhere text-ink-light">
              {description}
            </Dialog.Description>
          {/if}
          {@render children?.()}
        </div>
      {/if}
      {#if footer}<footer
          class={[
            "flex shrink-0 justify-end",
            settings
              ? `
                gap-3 pt-4
                max-sm:-mx-4 max-sm:border-t max-sm:border-sky-lighter
                max-sm:bg-sky-white max-sm:px-4
                max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]
                max-sm:shadow-[0_-2px_2.5px_rgba(0,0,0,0.05)]
              `
              : sheet
                ? "mt-2 flex-wrap gap-2 border-t border-sky-lighter pt-3"
                : "mt-5 gap-2.5 border-t border-sky-lighter pt-5",
            actionFooter && "md:px-1",
            sheet && "[&_button]:min-h-11",
            help && "max-md:mt-2 max-md:pt-2",
            (settings || actionFooter || sheet || reader) &&
              `
                [&_button]:max-w-full [&_button]:min-w-0
                [&_button]:wrap-anywhere [&_button]:whitespace-normal
              `,
          ]}
        >
          {@render footer()}
        </footer>{/if}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
