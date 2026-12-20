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

export function readStatementDrafts(userId: string) {
  const { storage, prefix } = draftStorage({
    kind: "user",
    userId,
  });
  const drafts = new Map<string, string>();
  for (const key of Object.keys(storage)) {
    if (!key.startsWith(prefix)) continue;
    const body = storage.getItem(key);
    if (body !== null) drafts.set(key.slice(prefix.length), body);
  }
  return drafts;
}

export interface MergedStatementDraft {
  guestUserId: string;
  userId: string;
  conversationId: string;
  body: string;
}

export function mergeStatementDrafts({
  guestUserId,
  userId,
  captured,
  onCopy,
}: {
  guestUserId: string;
  userId: string;
  captured?: ReadonlyMap<string, string>;
  onCopy?: (draft: MergedStatementDraft) => void;
}): void {
  const { storage, prefix } = draftStorage({ kind: "user", userId });
  // Another tab can already have retired the guest namespace. Prefer any
  // newer saved text still present, without replacing an account draft.
  const drafts = new Map(captured);
  for (const [slug, body] of readStatementDrafts(guestUserId))
    drafts.set(slug, body);
  for (const [slug, body] of drafts) {
    const target = prefix + slug;
    if (storage.getItem(target) !== null) continue;
    storage.setItem(target, body);
    onCopy?.({ guestUserId, userId, conversationId: slug, body });
  }
}
