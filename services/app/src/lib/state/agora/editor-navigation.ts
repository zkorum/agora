import { createContext } from "svelte";
import { SvelteSet } from "svelte/reactivity";

interface EditorNavigation {
  needsDecision: () => boolean;
  requestClose: (afterClose?: () => void) => void;
  requestPageExit?: (afterClose?: () => void) => void;
  skipWhenClean?: boolean;
}

type Register = (editor: EditorNavigation) => () => void;
const [getRegister, setRegister, hasRegister] = createContext<Register>();

export function provideEditorNavigation() {
  const editors = new SvelteSet<EditorNavigation>();
  setRegister((editor) => {
    editors.add(editor);
    return () => editors.delete(editor);
  });
  // An untouched child must still close before we can ask its dirty parent.
  return (pageNeedsDecision: boolean) => {
    const open = [...editors].filter(
      (editor) => !editor.skipWhenClean || editor.needsDecision(),
    );
    const top = open.at(-1);
    // A routed editor can confirm the entire exit without losing its URL or
    // closing the editor before the user chooses whether to keep editing.
    if (pageNeedsDecision && top?.requestPageExit)
      return { requestClose: top.requestPageExit };
    return pageNeedsDecision || open.some((editor) => editor.needsDecision())
      ? top
      : undefined;
  };
}

export function getEditorRegistration() {
  // Standalone editors (e.g. Storybook) still guard local dismissal.
  return hasRegister() ? getRegister() : undefined;
}
