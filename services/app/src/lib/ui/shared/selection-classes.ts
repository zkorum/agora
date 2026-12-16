const boundedPopup =
  "flex max-h-[min(340px,var(--viewport-height)*0.5,var(--selection-available-height))] flex-col";

export const selectionClasses = {
  boundedPopup,
  control:
    "items-center min-w-0 border border-sky-lighter bg-sky-white font-medium text-start text-ink-base cursor-pointer outline-none [&:hover:not(:disabled):not([data-disabled]):not(:focus-within)]:border-sky-dark focus-within:border-primary-base focus-within:ring-2 focus-within:ring-primary-light focus-visible:border-primary-base focus-visible:ring-2 focus-visible:ring-primary-light aria-invalid:border-red-darkest disabled:bg-sky-lightest disabled:opacity-55 disabled:cursor-not-allowed data-disabled:bg-sky-lightest data-disabled:opacity-55 data-disabled:cursor-not-allowed",
  compactControl:
    "inline-flex min-h-10 gap-2 rounded-lg px-3 py-2 text-sm pointer-coarse:min-h-11",
  fieldControl:
    "flex w-full min-h-11 gap-3 rounded-xl p-4 text-base tracking-ui",
  action:
    "grid min-w-8 min-h-6 shrink-0 cursor-pointer place-items-center self-stretch rounded-sm border-0 bg-transparent p-0 text-ink-light focus-visible:outline-2 focus-visible:outline-primary-base focus-visible:outline-offset-2 disabled:cursor-not-allowed pointer-coarse:min-h-11 pointer-coarse:min-w-11",
  content: `${boundedPopup} z-100 max-w-[min(calc(100vw-24px),var(--selection-available-width))] overflow-hidden rounded-xl border border-sky-lighter bg-sky-white p-1 text-start text-ink-base shadow-[0_8px_24px_#211a3326]`,
  compactContent:
    "min-w-[min(max(12rem,var(--selection-anchor-width)),var(--selection-available-width))] text-sm",
  fieldContent: "w-(--selection-anchor-width) min-w-0 text-base",
  viewport: "min-h-0 overscroll-contain",
  option:
    "flex min-h-11 shrink-0 cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 outline-none data-selected:font-medium data-selected:not-data-highlighted:bg-primary-lightest data-highlighted:bg-sky-lighter data-disabled:cursor-not-allowed data-disabled:opacity-45",
  status: "m-0 px-3 py-3.5 text-sm text-ink-light",
};
