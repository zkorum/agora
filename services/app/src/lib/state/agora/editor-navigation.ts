import { createContext } from "svelte";
import { SvelteSet } from "svelte/reactivity";

interface EditorNavigation {
  needsDecision: () => boolean;
  requestClose: (afterClose?: () => void) => void;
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
    return pageNeedsDecision || open.some((editor) => editor.needsDecision())
      ? open.at(-1)
      : undefined;
  };
}

export function getEditorRegistration() {
  // Standalone editors (e.g. Storybook) still guard local dismissal.
  return hasRegister() ? getRegister() : undefined;
}
