interface Entry {
  token: string;
  questionId?: string;
}

/** One mounted activity owns the trail. History holds opaque markers only;
 * returning to an earlier question reads the viewer's current answers. */
export function createOnboardingNavigation({
  currentToken,
  push,
  move,
}: {
  currentToken: () => string | undefined;
  push: (token: string) => Promise<void>;
  move: (target: { delta: number; token: string | undefined }) => void;
}) {
  const entries: Entry[] = [];
  let position = -1;
  let pushing: string | undefined;
  let returning: (() => void) | undefined;

  function reset() {
    entries.length = 0;
    position = -1;
    pushing = undefined;
    returning = undefined;
  }

  async function enter(questionId?: string) {
    const current = entries.at(position);
    // Retries and transitions past completed gates (login, consent) reuse
    // the sheet. Only distinct survey questions can be revisited.
    if (
      current &&
      (!questionId || !current.questionId || current.questionId === questionId)
    ) {
      current.questionId = questionId;
      return;
    }
    const token = crypto.randomUUID();
    pushing = token;
    try {
      await push(token);
      if (pushing === token && currentToken() === token) {
        position++;
        entries.splice(position, entries.length, { token, questionId });
      }
    } catch {
      // A rejected shallow navigation must not strand the caller's promise.
      // Keep the dialog usable on the current entry without claiming a push.
      if (current && pushing === token) current.questionId = questionId;
    } finally {
      if (pushing === token) pushing = undefined;
    }
  }

  function back() {
    if (position > 0 && !returning && !pushing)
      move({ delta: -1, token: entries[position - 1]?.token });
  }

  function forwardToQuestion(questionIds: readonly string[]) {
    const next = entries.at(position + 1);
    if (
      returning ||
      pushing ||
      entries[position]?.token !== currentToken() ||
      !next?.questionId ||
      !questionIds.includes(next.questionId)
    )
      return false;
    move({ delta: 1, token: next.token });
    return true;
  }

  function restore({
    token,
    onQuestion,
    onExit,
  }: {
    token: string | undefined;
    onQuestion: (questionId: string) => void;
    onExit: () => void;
  }) {
    if (
      position < 0 ||
      (pushing && pushing === token) ||
      entries[position]?.token === token
    )
      return;
    const index = entries.findIndex((entry) => entry.token === token);
    const questionId = entries[index]?.questionId;
    if (questionId !== undefined) {
      position = index;
      onQuestion(questionId);
      return;
    }
    const finish = returning ?? onExit;
    reset();
    finish();
  }

  function leave(finish: () => void) {
    if (returning) return;
    if (position < 0 || entries[position]?.token !== currentToken()) {
      reset();
      finish();
      return;
    }
    // Wait for traversal before resuming an editor or starting another navigation.
    returning = finish;
    move({ delta: -(position + 1), token: undefined });
  }

  return { enter, restore, back, forwardToQuestion, leave, reset };
}
