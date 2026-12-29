<script lang="ts">
  import { Dialog } from "bits-ui";
  import { tick, untrack } from "svelte";
  import { MediaQuery, SvelteSet } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";

  import { bottomSheetDrag } from "./bottom-sheet-drag.js";
  import Button from "./button.svelte";
  import DialogBackButton from "./dialog-back-button.svelte";
  import {
    type DialogView,
    getDialogHistory,
    getDialogViews,
    provideDialogViews,
  } from "./dialog-views.js";
  import Icon from "./icon.svelte";
  import { desktopMediaQueries } from "./responsive.js";
  import type { DialogProps, DialogVisit } from "./view-types.js";

  let {
    title,
    questionHeading,
    headerSummary,
    description,
    progress,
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
    previewExit,
    headingRole,
    closeLabel = m.workspace_dialog_close(),
    closeDisabled = false,
    backAction,
    internal = false,
    narrowView = false,
    host,
    registerContent,
    viewGuard,
    reopen,
  }: DialogProps & {
    questionHeading?: { id: string; required: boolean; describedBy?: string };
  } = $props();
  const enclosing = getDialogViews();
  const parent = $derived(host ?? enclosing);
  const history = getDialogHistory();
  const hosted = $derived(internal && !!parent);
  const visiting = $derived(hosted && open);
  const id = $props.id();
  const views = new SvelteSet<DialogView>();
  const stack = $derived([...views]);
  const active = $derived(stack.at(-1));
  const previousTitle = $derived(stack.at(-2)?.title ?? title);
  const visibleTitle = $derived(active?.title ?? title);
  const back = $derived(active ? active.back : backAction);
  const hasBack = $derived(!!active || !!back);
  const locked = $derived(
    active?.navigation === "decision"
      ? !!active.disabled
      : closeDisabled || stack.some((view) => view.disabled),
  );
  let backRef = $state.raw<HTMLElement | null>(null);
  let editorBody: HTMLDivElement | undefined;
  let editorSize = $state.raw<{ width: number; height: number }>();
  let compact = $state(false);
  let exitFrom: DialogView | undefined;

  function observeHeading(heading: HTMLElement) {
    const pane = heading.closest<HTMLElement>("[data-dialog-scroll-body]");
    if (!pane) return;
    function update() {
      if (pane)
        compact =
          heading.getBoundingClientRect().bottom <=
          pane.getBoundingClientRect().top;
    }
    const observer = new IntersectionObserver(update, { root: pane });
    observer.observe(heading);
    update();
    return () => {
      observer.disconnect();
      compact = false;
    };
  }

  function scrollToTop(event: MouseEvent) {
    if (event.currentTarget instanceof HTMLElement)
      event.currentTarget.parentElement
        ?.querySelector("button")
        ?.focus({ preventScroll: true });
    contentRef
      ?.querySelector<HTMLElement>("[data-dialog-scroll-body]:not([inert])")
      ?.scrollTo({ top: 0 });
  }

  function rememberBody(node: HTMLDivElement) {
    editorBody = node;
    return () => {
      editorBody = undefined;
    };
  }

  async function focusView(view: DialogView) {
    await tick();
    if (active === view && !view.attach)
      backRef?.focus({ preventScroll: true });
  }

  function trackVisit(visit: DialogVisit) {
    const host = contentRef;
    const reopen = visit.reopen;
    return history?.track({
      owner: id,
      guarded: () =>
        locked || active?.navigation === "decision" || !!visit.guarded?.(),
      dismiss: () => {
        if (locked) return;
        if (active?.navigation === "decision") active.dismiss();
        else visit.dismiss();
      },
      reopen:
        reopen &&
        (() => {
          if (host?.isConnected && open && !locked) reopen();
        }),
    });
  }

  // One Bits root owns the overlay, focus trap and escape key. The inactive
  // editors remain mounted (including selection, undo history and scroll).
  function showView(view: DialogView) {
    if (hosted && parent) return parent(view);
    if (!views.size && editorBody) {
      editorSize = {
        width: editorBody.offsetWidth,
        height: editorBody.offsetHeight,
      };
    }
    const host = contentRef;
    const opener = document.activeElement;
    const previous = active;
    views.add(view);
    // A prompt must not change the history delta of a pending navigation.
    // A routed view already has its own entry.
    const leave = view.navigation ? undefined : trackVisit(view);
    void focusView(view);
    return () => {
      views.delete(view);
      const exiting = exitFrom === view;
      if (exiting) exitFrom = undefined;
      const resume = async () => {
        await tick();
        if (!host?.isConnected || !open) return;
        if (active !== previous) return;
        const event = new Event("closeAutoFocus", { cancelable: true });
        view.restore?.(event);
        if (exiting) {
          requestOpen(false);
          return;
        }
        if (
          !event.defaultPrevented &&
          opener instanceof HTMLElement &&
          opener.isConnected
        )
          opener.focus({ preventScroll: true });
      };
      if (leave) leave(() => void resume());
      else void resume();
    };
  }
  provideDialogViews((view) => untrack(() => showView(view)));

  function registerView() {
    if (!parent || !visiting) return;
    return parent({
      id,
      navigation: typeof internal === "string" ? internal : undefined,
      get title() {
        return title;
      },
      get description() {
        return description;
      },
      get headingRole() {
        return headingRole;
      },
      get previewExit() {
        return previewExit;
      },
      get narrowView() {
        return narrowView;
      },
      get body() {
        return children;
      },
      get footer() {
        return footer;
      },
      get back() {
        return backAction;
      },
      get disabled() {
        return closeDisabled;
      },
      get reopen() {
        return reopen;
      },
      get guarded() {
        return viewGuard?.needsDecision;
      },
      get exit() {
        return viewGuard?.exit;
      },
      get onEscape() {
        return contentProps.onEscapeKeydown;
      },
      dismiss() {
        if (!closeDisabled) requestOpen(false);
      },
      attach: (node) =>
        untrack(() => {
          contentRef = node;
          const unregister = registerContent?.(node);
          const event = new Event("openAutoFocus", { cancelable: true });
          contentProps.onOpenAutoFocus?.(event);
          if (!event.defaultPrevented) node.focus({ preventScroll: true });
          return () => {
            unregister?.();
            contentRef = null;
          };
        }),
      get restore() {
        return contentProps.onCloseAutoFocus;
      },
    });
  }
  $effect(registerView);

  // A bound getter can read the current step. Only a real close or unmount
  // should release this dialog's Forward callbacks, not a change of step.
  const isOpen = $derived(open);
  function forgetForwardOnClose() {
    if (!isOpen || !history) return;
    return () => {
      history.forget(id);
    };
  }
  $effect(forgetForwardOnClose);

  // Keep the same entry when the step's label or loading state changes.
  const step = $derived(
    typeof backAction === "object" ? backAction : undefined,
  );
  const localStep = $derived(open && !!step);
  function trackStep() {
    if (!localStep) return;
    return untrack(() => (step ? trackVisit(step) : undefined));
  }
  $effect(trackStep);

  function requestOpen(next: boolean) {
    if (!next && locked) return;
    if (!next && active) {
      const view = active;
      if (view.navigation) {
        view.dismiss();
        return;
      }
      const finish = () => {
        exitFrom = view;
      };
      if (view.exit) view.exit(finish);
      else {
        finish();
        view.dismiss();
      }
      return;
    }
    open = next;
    rootProps.onOpenChange?.(next);
  }

  function goBack() {
    if (locked) return;
    // Hosted views belong to this dialog; their own local steps are tracked
    // by the nested dialog that supplied the Back action.
    if (typeof back === "object") {
      if (!history?.back(active?.id ?? id)) back.dismiss();
    } else if (active && (active.navigation || !history?.back(id)))
      active.dismiss();
  }

  function escape(event: KeyboardEvent) {
    if (typeof back === "object") {
      event.preventDefault();
      goBack();
      return;
    }
    if (!active) {
      contentProps.onEscapeKeydown?.(event);
      return;
    }
    active.onEscape?.(event);
    if (event.defaultPrevented) return;
    event.preventDefault();
    goBack();
  }

  const settings = $derived(variant === "settings");
  const auth = $derived(variant === "auth");
  const help = $derived(variant === "help");
  const preview = $derived(variant === "preview");
  const frame = $derived(typeof variant === "object" ? variant : undefined);
  const composer = $derived(variant === "composer");
  const surveyEditor = $derived(variant === "survey-editor");
  const survey = $derived(variant === "survey");
  const exitLabel = $derived(
    active ? active.previewExit : (frame?.exit ?? previewExit),
  );
  const surveyQuestion = $derived(variant === "survey-question");
  const participantQuestion = $derived(
    surveyQuestion && !active ? questionHeading : undefined,
  );
  const reader = $derived(variant === "reader");
  const participantAction = $derived(variant === "participant-action");
  const menu = $derived(variant === "participant-menu");
  const headingClasses = {
    standard: "text-title-xs md:text-title-sm",
    compact: "text-lg tracking-ui",
    confirmation: "text-xl tracking-ui",
    hidden: "sr-only",
  };
  const effectiveHeadingRole = $derived(
    active?.headingRole ??
      (active && headingRole !== "compact" ? undefined : headingRole) ??
      (participantAction || composer || preview ? "compact" : "standard"),
  );
  const hiddenTitle = $derived(effectiveHeadingRole === "hidden");
  const confirmation = $derived(effectiveHeadingRole === "confirmation");
  const fullScreen = $derived(
    settings ||
      variant === "editor" ||
      (surveyEditor && headingRole !== "confirmation"),
  );
  const expandedSurveyEditor = $derived(surveyEditor && !confirmation);
  const sheet = $derived(!fullScreen && !preview && !frame);
  const participantSheet = $derived(
    composer || survey || surveyQuestion || participantAction || menu,
  );
  const desktop = new MediaQuery(desktopMediaQueries.md);
  const mobileSheet = $derived(sheet && !desktop.current);
  let shortViewport = $state(false);
  const scrollTitle = $derived(
    !frame &&
      ((hasBack && !participantQuestion) ||
        (mobileSheet && auth && !!children) ||
        (surveyQuestion && shortViewport && !hiddenTitle)),
  );
  const inlineQuestion = $derived(
    participantQuestion && !scrollTitle && (mobileSheet || hasBack),
  );
  const headerClasses = $derived([
    "flex shrink-0 items-center",
    hiddenTitle || (surveyQuestion && scrollTitle)
      ? "justify-end"
      : "justify-between",
    frame &&
      `
        flex-wrap gap-y-3 border-b border-sky-lighter bg-sky-white px-3 py-2
        md:px-6
      `,
    preview ? "gap-2 border-b border-sky-lighter pb-2" : "gap-x-3",
    sheet && "max-md:flex-wrap",
    (expandedSurveyEditor || (auth && !scrollTitle)) &&
      "border-b border-sky-lighter pb-4",
    auth && !scrollTitle && "mb-6",
  ]);
  const actionFooter = $derived(
    Boolean(footer) &&
      (!variant || help || variant === "editor" || surveyEditor) &&
      footerInset === "action",
  );
  // A virtual keyboard can pan and shrink the visual viewport without
  // resizing the layout viewport (or dvh).
  function fitVisibleViewport(dialog: HTMLElement) {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      shortViewport = viewport.height < 384;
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
  <div
    {@attach hasBack && !hiddenTitle ? observeHeading : undefined}
    class={hiddenTitle
      ? "contents"
      : scrollTitle
        ? surveyQuestion || confirmation
          ? "mb-2 min-w-0"
          : "mb-4 min-w-0 border-b border-sky-lighter pb-3"
        : inlineQuestion
          ? "min-w-0 flex-1"
          : mobileSheet
            ? headerClasses
            : "contents"}
  >
    <Dialog.Title
      class={!active && (headerSummary || frame)
        ? "sr-only"
        : [
            "min-w-0 font-semibold wrap-anywhere text-ink-dark",
            menu && "max-md:sr-only",
            headingClasses[effectiveHeadingRole],
            (auth || (survey && backAction)) && "flex-1",
          ]}
    >
      {#if participantQuestion}
        {#key participantQuestion.id}
          <span
            id={participantQuestion.id}
            aria-describedby={participantQuestion.describedBy}
            tabindex="-1"
            class="block"
          >
            <bdi>{visibleTitle}</bdi>
            {#if participantQuestion.required}
              <span class="text-red-darkest" aria-hidden="true">*</span>
              <span class="sr-only">{m.gathering_format_required()}</span>
            {/if}
          </span>
        {/key}
      {:else}
        {visibleTitle}
      {/if}
    </Dialog.Title>
    {#if !active && !frame}{@render headerSummary?.()}{/if}
  </div>
{/snippet}

{#if !hosted}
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
        {@attach registerContent}
        bind:ref={contentRef}
        inert={!open || contentProps.inert}
        onEscapeKeydown={escape}
        escapeKeydownBehavior={locked
          ? "ignore"
          : contentProps.escapeKeydownBehavior}
        interactOutsideBehavior={locked
          ? "ignore"
          : contentProps.interactOutsideBehavior}
        {dir}
        class={[
          `
            fixed inset-x-0 bottom-(--dialog-bottom,0px)
            z-[calc(91+2*var(--bits-dialog-depth,0))] mx-auto flex w-full
            flex-col overflow-y-auto overscroll-contain border
            border-sky-lighter font-sans text-sm/normal text-ink-dark
            shadow-[0_16px_64px_#211a3326]
            [--dialog-height:var(--viewport-height)]
            md:top-(--dialog-top,0px) md:my-auto
          `,
          !sheet && "max-h-(--dialog-height)",
          sheet &&
            (reader
              ? `
                [--sheet-limit:min(34rem,var(--dialog-height)*0.8)]
                md:max-h-(--sheet-limit)
              `
              : "max-md:[--sheet-limit:calc(var(--dialog-height)*0.9)]"),
          sheet &&
            `
              h-fit
              max-md:max-h-[min(var(--sheet-limit),var(--dialog-height)-env(safe-area-inset-top))]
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
              max-md:h-(--dialog-height) max-md:rounded-none
              max-md:pt-[max(1rem,env(safe-area-inset-top))]
              max-md:pb-[max(1rem,env(safe-area-inset-bottom))]
            `,
          frame && "h-(--dialog-height) bg-sky-off-white",
          confirmation && (survey || surveyQuestion) && "md:w-[594px]",
          preview &&
            `
              h-(--dialog-height) bg-sky-white
              pt-[max(0.5rem,env(safe-area-inset-top))]
              md:h-fit md:max-h-[calc(var(--dialog-height)-2rem)]
              md:w-[min(48rem,calc(100vw-2rem))] md:rounded-2xl md:px-6 md:pt-4
            `,
          (participantAction || menu) &&
            `
              bg-sky-white
              md:max-h-[calc(var(--dialog-height)-2rem)]
              md:max-w-[min(28rem,calc(100vw-2rem))] md:rounded-2xl md:p-6
            `,
          survey &&
            `
              bg-sky-white
              md:max-h-[min(55rem,calc(var(--dialog-height)-2rem))]
              md:max-w-[min(64rem,calc(100vw-2rem))] md:rounded-xl md:p-8
            `,
          surveyQuestion &&
            `
              bg-sky-white
              md:max-h-[min(55rem,calc(var(--dialog-height)-2rem))]
              md:max-w-[min(56rem,calc(100vw-2rem))] md:rounded-xl md:px-6
              md:pt-5 md:pb-4
            `,
          composer &&
            `
              bg-sky-lightest [--composer-height:var(--dialog-height)]
              [--composer-writing-height:clamp(7rem,calc(var(--composer-height)-14rem),19rem)]
              md:max-h-[calc(var(--dialog-height)-1rem)]
              md:max-w-[min(40rem,calc(100vw-2rem))] md:rounded-2xl md:px-6
              md:pt-5 md:pb-4
            `,
          !participantSheet &&
            !preview &&
            !frame && [
              "md:max-w-[calc(100vw-32px)]",
              !reader && "md:max-h-[calc(var(--dialog-height)-32px)]",
              (settings || surveyEditor || wide) && !confirmation
                ? "md:w-5xl"
                : "md:w-[594px]",
              auth || reader || surveyEditor
                ? "bg-sky-white"
                : "bg-sky-lightest",
              settings && !confirmation
                ? "md:h-[800px] md:rounded-xl md:px-8 md:pt-8 md:pb-4"
                : auth
                  ? "md:rounded-xl md:p-8"
                  : [
                      "md:pt-7",
                      expandedSurveyEditor
                        ? `
                          md:h-[min(880px,calc(var(--viewport-height)-32px))]
                          md:rounded-xl md:px-6
                        `
                        : "md:h-fit md:rounded-2xl md:px-7",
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
          {#if !scrollTitle && !inlineQuestion}{@render heading()}{/if}
          {#if exitLabel}
            {@render frame?.toolbar()}
            <Button
              variant="solid"
              size="control"
              disabled={locked}
              onclick={() => {
                if (hasBack) goBack();
                else requestOpen(false);
              }}
              class={[
                "ms-auto min-h-11 max-w-full wrap-anywhere whitespace-normal",
                mobileSheet && "sticky top-0 z-10 mt-3 shrink-0",
              ]}
            >
              {@render exitLabel()}
            </Button>
          {:else}
            <!-- Keep the same focus target across rotation and breakpoint changes. -->
            <div
              class={[
                mobileSheet || hasBack
                  ? `
                    sticky top-0 z-10 order-first flex w-full min-w-0 shrink-0
                    items-center justify-end bg-inherit
                  `
                  : "contents",
                hasBack && !mobileSheet && !surveyQuestion && "mb-2",
                (hasBack || inlineQuestion) && mobileSheet && "pt-5 pb-1",
                inlineQuestion && "gap-3",
              ]}
            >
              {#if hasBack}
                <div
                  class="
                    group/dialog-nav relative z-10 me-auto flex min-w-0
                    items-center gap-1
                  "
                  data-compact={compact ? "" : undefined}
                >
                  {#if typeof back === "function"}
                    {@render back()}
                  {:else}
                    <DialogBackButton
                      id={back?.id}
                      label={back?.label ?? previousTitle}
                      disabled={locked || !!back?.guarded?.()}
                      bind:ref={backRef}
                      onclick={goBack}
                    />
                  {/if}
                  {#if compact}
                    <Button
                      variant="unstyled"
                      class="
                        min-h-[44px] min-w-0 cursor-pointer truncate rounded-lg
                        px-1 text-start font-semibold
                        focus-visible:outline-2
                        focus-visible:outline-primary-base
                      "
                      title={m.app_nav_scroll_to_top()}
                      onclick={scrollToTop}>{visibleTitle}</Button
                    >
                  {/if}
                </div>
              {/if}
              {#if inlineQuestion}{@render heading()}{/if}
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
                      size-[44px]
                      hover:bg-sky-lighter
                      focus-visible:outline-offset-2
                      md:border md:border-sky-lighter md:bg-sky-white
                    `,
                ]}
                aria-label={active ? m.workspace_dialog_close() : closeLabel}
                disabled={locked}
              >
                {#if mobileSheet}
                  <!-- The sticky row positions this second hit area. The gap
                     between it and the icon stays outside the button. -->
                  <span
                    aria-hidden="true"
                    class={[
                      `
                        absolute inset-x-0 top-0 mx-auto grid h-[44px] w-[80px]
                        cursor-grab justify-center
                        active:cursor-grabbing
                        [button:disabled_&]:cursor-not-allowed
                      `,
                      hasBack || inlineQuestion
                        ? "items-start pt-2.5"
                        : "items-center",
                    ]}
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
        {#if !active && description && !help && !reader && !scrollTitle}
          <Dialog.Description
            class={settings
              ? "sr-only"
              : [
                  "mt-2 shrink-0 wrap-anywhere text-ink-light",
                  children && !surveyQuestion && "mb-5",
                ]}>{description}</Dialog.Description
          >
        {/if}
        {#if !active}{@render progress?.()}{/if}
        {#if children !== undefined || ((help || reader) && !!description) || backAction}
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
            inert={!!active}
            style:--editor-width={active &&
              editorSize &&
              `${editorSize.width}px`}
            style:--editor-height={active &&
              editorSize &&
              `${editorSize.height}px`}
            class={[
              // A hidden or resized form can lose both its own scroll position
              // and that of nested panels, such as project creation's fieldset.
              active &&
                `
                  invisible absolute inset-0 h-(--editor-height) max-h-full
                  w-(--editor-width) max-w-full
                `,
              active && confirmation && "md:fixed",
              // If header and actions alone fill the visible viewport, let the
              // dialog scroll too rather than collapsing its body to zero.
              "min-w-0",
              // Chain to the sheet (which contains overscroll) so a swipe
              // past the body can reach actions below a very short viewport.
              sheet && "max-md:overscroll-y-auto",
              frame
                ? "flex min-h-40 flex-1 flex-col overflow-hidden"
                : scrollTitle && !active
                  ? "min-h-0 overflow-auto"
                  : settings
                    ? "mt-4 min-h-40 flex-1 overflow-auto"
                    : `
                      overflow-auto
                      not-empty:min-h-12
                    `,
              fullScreen && "max-md:flex-1",
              expandedSurveyEditor && "flex-1",
              reader && "mt-3 scrollbar-gutter-stable overscroll-contain",
              // End spacing must scroll away, not lift the preview's sticky submit bar.
              preview &&
                `
                  min-w-0 overscroll-contain pt-3
                  after:block after:h-[max(0.75rem,env(safe-area-inset-bottom))]
                `,
              composer && "mt-2 overscroll-contain p-1",
              surveyQuestion && "overscroll-contain px-1 py-2",
              (survey || participantAction) && [
                "overscroll-contain px-1",
                !description && "mt-2",
                headingRole === "confirmation"
                  ? "py-1"
                  : `
                    border-t border-sky-lighter py-4
                    md:py-6
                  `,
              ],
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
            {#if scrollTitle && !active}{@render heading()}{/if}
            {#if !active && (help || reader || scrollTitle) && description}
              <Dialog.Description
                class={[
                  "wrap-anywhere text-ink-light",
                  surveyQuestion ? "mb-2" : "mb-4",
                ]}
              >
                {description}
              </Dialog.Description>
            {/if}
            {@render children?.()}
          </div>
        {/if}
        {#each stack as view (view)}
          <div
            id={view.id}
            data-dialog-scroll-body
            inert={active !== view}
            tabindex="-1"
            {@attach view.attach}
            class={[
              `
                mt-3 min-h-12 min-w-0 overflow-auto overscroll-contain p-1
                outline-none
                motion-safe:animate-[fade-in_120ms_ease-out]
              `,
              !participantAction && "scrollbar-gutter-stable",
              view.narrowView && "*:mx-auto *:max-w-xl",
              active !== view && "invisible absolute inset-0",
              (settings || surveyEditor) && !confirmation && "flex-1",
              fullScreen && "max-md:flex-1",
              sheet && "max-md:overscroll-y-auto",
            ]}
          >
            {#if active === view}{@render heading()}{/if}
            {#if view.description}
              <!-- The editor can visually hide its description via contentProps.
                 A guide's introduction is part of the visible instructions. -->
              <div
                class={["wrap-anywhere text-ink-light", view.body && "mb-4"]}
              >
                {#if active === view}
                  <Dialog.Description class="[&&&]:not-sr-only">
                    {view.description}
                  </Dialog.Description>
                {:else}
                  {view.description}
                {/if}
              </div>
            {/if}
            {@render view.body?.()}
          </div>
          {#if view.footer}
            <footer
              hidden={active !== view}
              class={[
                `
                  flex shrink-0 flex-wrap justify-end gap-2
                  pb-[env(safe-area-inset-bottom)]
                  [&_button]:min-w-0 [&_button]:wrap-anywhere
                  [&_button]:whitespace-normal
                  max-md:[&_button]:min-h-11
                `,
                confirmation ? "mt-5" : "mt-3 border-t border-sky-lighter pt-3",
                view.narrowView && "mx-auto w-full max-w-xl",
              ]}
            >
              {@render view.footer()}
            </footer>
          {/if}
        {/each}
        {#if footer}<footer
            hidden={!!active}
            class={[
              "flex shrink-0 flex-wrap justify-end",
              confirmation
                ? "mt-6 gap-2.5"
                : settings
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
                [&_button]:max-w-full [&_button]:min-w-0
                [&_button]:wrap-anywhere [&_button]:whitespace-normal
                max-md:[&_button]:h-auto max-md:[&_button]:min-h-11
              `,
            ]}
          >
            {@render footer()}
          </footer>{/if}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
{/if}
