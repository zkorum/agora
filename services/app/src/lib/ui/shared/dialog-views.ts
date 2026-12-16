import { createContext, type Snippet } from "svelte";
import type { Attachment } from "svelte/attachments";

import type { DialogProps } from "./view-types.js";

export interface DialogVisit {
  dismiss: () => void;
  guarded?: () => boolean;
  reopen?: () => void;
}

export interface DialogView extends DialogVisit {
  id: string;
  title: string;
  description?: string;
  body?: Snippet;
  back?: Snippet;
  footer?: Snippet;
  headingRole?: DialogProps["headingRole"];
  disabled?: boolean;
  attach?: Attachment<HTMLDivElement>;
  restore?: () => void;
  exit?: (resume: () => void) => void;
  onEscape?: (event: KeyboardEvent) => void;
}

type ShowView = (view: DialogView) => () => void;
const [getHost, setHost, hasHost] = createContext<ShowView>();

export function provideDialogViews(show: ShowView) {
  setHost(show);
}

export function getDialogViews() {
  return hasHost() ? getHost() : undefined;
}

/** The workspace supplies shallow history; standalone UI previews stay local. */
type TrackVisit = (visit: DialogVisit) => (resume?: () => void) => void;
const [getHistory, setHistory, hasHistory] = createContext<TrackVisit>();
export { setHistory as provideDialogHistory };

export function getDialogHistory() {
  return hasHistory() ? getHistory() : undefined;
}
