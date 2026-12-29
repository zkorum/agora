import type { Button, Dialog, RadioGroup } from "bits-ui";
import type { Snippet } from "svelte";
import type { Attachment } from "svelte/attachments";

import type { CollectionFilter } from "./collection-filter.js";
import type { DialogHost } from "./dialog-views.js";

export type CollectionTextSnippet = Snippet<
  [title: string, description?: string]
>;

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "soft"
  | "outline"
  | "tinted-outline"
  | "ghost"
  | "solid"
  | "neutral"
  | "quiet"
  | "danger"
  | "unstyled";
export type ButtonSize = "sm" | "md" | "lg" | "block" | "control" | "icon";

interface ButtonPresentationProps {
  loading?: boolean;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: Button.RootProps["disabled"];
  class?: Button.RootProps["class"];
  children: Snippet;
  ref?: Button.RootProps["ref"];
  trailingIcon?: string;
}

type AnchorRootProps = Extract<Button.RootProps, { href: unknown }>;
type NativeRootProps = Exclude<Button.RootProps, AnchorRootProps>;

export type ButtonAnchorProps = ButtonPresentationProps &
  Omit<AnchorRootProps, keyof ButtonPresentationProps | "href"> & {
    href: NonNullable<AnchorRootProps["href"]>;
  };

export type ButtonNativeProps = ButtonPresentationProps &
  Omit<NativeRootProps, keyof ButtonPresentationProps> & {
    target?: undefined;
    rel?: undefined;
  };

export type ButtonProps = ButtonNativeProps | ButtonAnchorProps;

export type IconName = keyof typeof iconClasses;

// In forced colors, paint the mask with its parent's system foreground color.
const glyphMask =
  "bg-current mask-contain mask-no-repeat [forced-color-adjust:preserve-parent-color]";

export const iconClasses = {
  plus: "icon-[lucide--plus]",
  close: "icon-[lucide--x]",
  menu: "icon-[lucide--menu]",
  panel: "icon-[lucide--panel-left-close]",
  folder: "icon-[lucide--folder]",
  history: "icon-[lucide--history]",
  explore: "icon-[lucide--map]",
  bell: "icon-[lucide--bell]",
  search: "icon-[lucide--search]",
  grid: "icon-[lucide--layout-grid]",
  list: "icon-[lucide--list]",
  calendar: "icon-[lucide--calendar-days]",
  people: "icon-[lucide--users]",
  user: "icon-[lucide--user-round]",
  message: "icon-[lucide--message-square]",
  opinion: "icon-[meteor-icons--comment]",
  ranking: "icon-[mdi--sort-numeric-ascending]",
  results: "icon-[ph--chart-donut]",
  vote: "icon-[mdi--vote]",
  participants: "icon-[ph--users-fill]",
  share: "icon-[mdi--share]",
  analysis: "icon-[lucide--chart-column]",
  polis: `${glyphMask} mask-[url(/src/lib/assets/agora/project-detail/polis.svg)]`,
  gathering: `${glyphMask} mask-[url(/src/lib/assets/agora/project-detail/gathering.svg)]`,
  prioritizing: "icon-[lucide--chart-no-axes-column-increasing]",
  pairwise: `${glyphMask} mask-[url(/src/lib/assets/agora/methods/pairwise.svg)]`,
  bws: `${glyphMask} mask-[url(/src/lib/assets/agora/methods/bws.svg)]`,
  qv: `${glyphMask} mask-[url(/src/lib/assets/agora/methods/qv.svg)]`,
  more: "icon-[lucide--ellipsis-vertical]",
  link: "icon-[lucide--link]",
  settings: "icon-[lucide--sliders-horizontal]",
  eye: "icon-[lucide--eye]",
  desktop: "icon-[lucide--monitor]",
  mobile: "icon-[lucide--smartphone]",
  globe: "icon-[lucide--globe]",
  back: "icon-[lucide--arrow-left]",
  forward: "icon-[lucide--arrow-right]",
  chevronForward: "icon-[lucide--chevron-right]",
  chevron: "icon-[lucide--chevron-down]",
  check: "icon-[lucide--check] [forced-color-adjust:preserve-parent-color]",
  "circle-check": "icon-[lucide--circle-check]",
  "circle-x": "icon-[lucide--circle-x]",
  "clipboard-list": "icon-[lucide--clipboard-list]",
  "message-square-off": "icon-[lucide--message-square-off]",
  "shield-ban": "icon-[lucide--shield-ban]",
  "lock-open": "icon-[lucide--lock-open]",
  "file-down": "icon-[lucide--file-down]",
  "file-up": "icon-[lucide--file-up]",
  "file-warning": "icon-[lucide--file-warning]",
  "link-off": "icon-[lucide--unlink]",
  megaphone: "icon-[lucide--megaphone]",
  archive: "icon-[lucide--archive]",
  restore: "icon-[lucide--archive-restore]",
  clock: "icon-[lucide--clock]",
  shield: "icon-[lucide--shield-check]",
  mail: "icon-[lucide--mail]",
  sparkles: "icon-[lucide--sparkles]",
  building: "icon-[lucide--building-2]",
  minus: "icon-[lucide--minus]",
  thumbsUp: "icon-[lucide--thumbs-up]",
  thumbsDown: "icon-[lucide--thumbs-down]",
};

export type LanguageSelectVariant = "compact" | "header";

export interface Metric<Value extends number | undefined = number> {
  readonly label: string;
  readonly value: Value;
}

export interface SelectItem<Value extends string = string> {
  value: Value;
  label: string;
  disabled?: boolean;
  description?: string;
  searchText?: string;
}

export interface CollectionToolbarProps {
  label: string;
  hideLayout?: boolean;
  searchRef?: HTMLInputElement | null;
  searchSubmit?: { label: string; onsubmit: () => void };
  query?: string;
  filters?: readonly CollectionFilter[];
  dir?: "ltr" | "rtl";
  layout: "grid" | "list";
  onlayoutchange: (layout: "grid" | "list") => void;
}

export interface DialogVisit {
  dismiss: () => void;
  guarded?: () => boolean;
  reopen?: () => void;
}

export interface DialogProps {
  title: string;
  /** Decisions pause navigation and routed views already have a history entry. */
  internal?: boolean | "decision" | "routed";
  narrowView?: boolean;
  host?: DialogHost;
  reopen?: () => void;
  registerContent?: Attachment<HTMLDivElement>;
  viewGuard?: {
    needsDecision: () => boolean;
    exit: (resume: () => void) => void;
  };
  /** Alternate visible header. The title still names the dialog for assistive technology. */
  headerSummary?: Snippet;
  description?: string;
  /** Pinned below the header, outside the scrolling body. */
  progress?: Snippet;
  open?: boolean;
  children?: Snippet;
  footer?: Snippet;
  footerInset?: "action";
  /** Visual treatment only; the dialog title keeps its semantic heading level. */
  headingRole?: "compact" | "confirmation" | "hidden";
  variant?:
    | "editor"
    | "settings"
    | "auth"
    | "help"
    | "preview"
    | "composer"
    | "survey-editor"
    | "survey"
    | "survey-question"
    | "reader"
    | "participant-action"
    | "participant-menu"
    | { toolbar: Snippet; exit: Snippet };
  previewExit?: Snippet;
  /** A local step owns a shallow visit. Routed flows supply their own control. */
  backAction?: Snippet | (DialogVisit & { label: string; id?: string });
  closeLabel?: string;
  closeDisabled?: boolean;
  wide?: boolean;
  dir?: "ltr" | "rtl";
  rootProps?: Omit<Dialog.RootProps, "children" | "open">;
  contentProps?: Omit<
    Dialog.ContentProps,
    "child" | "children" | "ref" | "dir"
  >;
  contentRef?: Dialog.ContentProps["ref"];
}

export interface MobileNavDrawerProps {
  open?: boolean;
  desktop?: boolean;
  links?: { label: string; href: string }[];
  onNavigate?: () => void;
  action?: Snippet;
  children?: Snippet;
  navigation?: Snippet<[closeButton: Snippet]>;
  appearance?: "default" | "sidebar";
  title?: string;
  closeLabel?: string;
  dir?: "ltr" | "rtl";
  rootProps?: Omit<Dialog.RootProps, "children" | "open">;
  contentProps?: Omit<Dialog.ContentProps, "children" | "ref" | "dir">;
  contentRef?: Dialog.ContentProps["ref"];
}

export interface SegmentedControlProps<Value extends string> {
  label: string;
  items: readonly SegmentedControlItem<Value>[];
  value: NoInfer<Value> | "";
  onchange: (value: NoInfer<Value>) => void;
  appearance?: "pill" | "stretch" | "underline" | "unstyled" | "icon" | "list";
  itemContent?: Snippet<[SegmentedControlItem<Value>]>;
  disabled?: boolean;
  rootProps?: Omit<
    RadioGroup.RootProps,
    "value" | "children" | "disabled" | "ref" | "onValueChange"
  >;
  ref?: RadioGroup.RootProps["ref"];
}

export interface SegmentedControlItem<Value extends string = string> {
  value: Value;
  label: string;
  disabled?: boolean;
  count?: number;
}
