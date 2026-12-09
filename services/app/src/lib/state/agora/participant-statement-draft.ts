export type StatementDraftOwner =
  { kind: "user"; userId: string } | { kind: "visitor" };

function draftStorage(owner: StatementDraftOwner) {
  const namespace = "agora:participant:statement-draft:";
  return owner.kind === "user"
    ? {
        storage: window.localStorage,
        prefix: `${namespace}user:${encodeURIComponent(owner.userId)}:`,
      }
    : { storage: window.sessionStorage, prefix: `${namespace}visitor:` };
}

interface DraftLocation {
  owner: StatementDraftOwner;
  conversationId: string;
}

export function readStatementDraft({
  owner,
  conversationId,
}: DraftLocation): string {
  const { storage, prefix } = draftStorage(owner);
  return storage.getItem(prefix + conversationId) ?? "";
}

export function saveStatementDraft({
  owner,
  conversationId,
  body,
}: DraftLocation & { body: string }): void {
  const { storage, prefix } = draftStorage(owner);
  storage.setItem(prefix + conversationId, body);
}

export function removeStatementDraft({
  owner,
  conversationId,
  savedBody,
}: DraftLocation & { savedBody: string }): void {
  const { storage, prefix } = draftStorage(owner);
  const key = prefix + conversationId;
  // Another tab can explicitly save a newer draft while this editor is open.
  if (storage.getItem(key) === savedBody) storage.removeItem(key);
}

export function clearStatementDrafts(owner: StatementDraftOwner): void {
  const { storage, prefix } = draftStorage(owner);
  for (const key of Object.keys(storage)) {
    if (key.startsWith(prefix)) storage.removeItem(key);
  }
}
