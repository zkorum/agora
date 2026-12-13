import { createContext, type Snippet } from "svelte";

export interface DialogHelpPage {
  id: string;
  title: string;
  description?: string;
  body: Snippet;
  back?: Snippet;
  footer?: Snippet;
  dismiss: () => void;
}

type ShowHelp = (page: DialogHelpPage) => () => void;
const [getHost, setHost, hasHost] = createContext<ShowHelp>();

export function provideDialogHelp(show: ShowHelp) {
  setHost(show);
}

export function getDialogHelp() {
  return hasHost() ? getHost() : undefined;
}
