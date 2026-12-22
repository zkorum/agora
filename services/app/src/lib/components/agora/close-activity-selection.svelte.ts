import type { LinkedConversationSource } from "$logic/agora/linked-conversation.js";

export function createCloseActivitySelection() {
  let opening = $state.raw<readonly string[]>([]);
  let selected = $state.raw<readonly string[]>([]);
  return {
    reset(ids: readonly string[]) {
      opening = ids;
      selected = ids;
    },
    get dirty() {
      return (
        selected.length !== opening.length ||
        selected.some((id) => !opening.includes(id))
      );
    },
    includes(id: string) {
      return selected.includes(id);
    },
    set({ id, checked }: { id: string; checked: boolean }) {
      selected = selected.filter((item) => item !== id);
      if (checked) selected = [...selected, id];
    },
    ids(sources: readonly Pick<LinkedConversationSource, "id">[]) {
      return sources.map(({ id }) => id).filter((id) => selected.includes(id));
    },
  };
}
