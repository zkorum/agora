import { createContext, onMount, type Snippet } from "svelte";
import type { Attachment } from "svelte/attachments";
import { SvelteSet } from "svelte/reactivity";

import type { DialogProps, DialogVisit } from "./view-types.js";

export interface DialogView extends DialogVisit {
  id: string;
  title: string;
  description?: string;
  body?: Snippet;
  back?: DialogProps["backAction"];
  footer?: Snippet;
  headingRole?: DialogProps["headingRole"];
  previewExit?: Snippet;
  narrowView?: boolean;
  navigation?: "decision" | "routed";
  disabled?: boolean;
  attach?: Attachment<HTMLDivElement>;
  restore?: (event: Event) => void;
  exit?: (resume: () => void) => void;
  onEscape?: (event: KeyboardEvent) => void;
}

export type DialogHost = (view: DialogView) => () => void;
const [getHost, setHost, hasHost] = createContext<DialogHost>();

export function provideDialogViews(show: DialogHost) {
  setHost(show);
}

export function getDialogViews() {
  return hasHost() ? getHost() : undefined;
}

/** A workspace-owned view can outlive its trigger, e.g. while recovering
 * a deletion. Use the trigger's dialog for as long as it is mounted. */
export function createDialogHostContext() {
  const [getHosts, setHosts, hasHosts] = createContext<SvelteSet<DialogHost>>();
  return {
    provide() {
      const hosts = setHosts(new SvelteSet());
      return () => [...hosts].at(-1);
    },
    register() {
      const host = getDialogViews();
      if (!host || !hasHosts()) return;
      const hosts = getHosts();
      onMount(() => {
        hosts.add(host);
        return () => hosts.delete(host);
      });
    },
  };
}

/** The workspace supplies shallow history; standalone UI previews stay local. */
export interface TrackedDialogVisit extends DialogVisit {
  owner: string;
}
export interface DialogHistory {
  afterDismiss: () => Promise<boolean>;
  track: (visit: TrackedDialogVisit) => (resume?: () => void) => void;
  back: (owner: string) => boolean;
  forget: (owner: string) => void;
}
const [getHistory, setHistory, hasHistory] = createContext<DialogHistory>();
export { setHistory as provideDialogHistory };

export function getDialogHistory() {
  return hasHistory() ? getHistory() : undefined;
}
