import type { Dto } from "../../../../../shared/src/types/dto.js";
import {
  compareEdit,
  type EditChoice,
  type EditValues,
} from "../shared/compare-edit.js";
import type { PrioritizationMethod } from "./prioritization-method.js";

export type Settings = ReturnType<typeof Dto.conversationDraftSettings.parse>;
export type Gathering = ReturnType<typeof Dto.gatheringDraftEditor.parse>;
type Mapping = ReturnType<typeof Dto.mappingDraftEditor.parse>;
type Scope = Pick<Gathering, "draftSlugId" | "projectSlugId" | "revision">;

export interface DraftEdits<Snapshot, Patch> {
  readonly original: Snapshot;
  readonly current: Snapshot;
  readonly mine: Patch;
  /** Tombstones already observed by this editor but absent from both reads. */
  readonly retiredIds?: ReadonlySet<string>;
}

type Field =
  | ({ field: "conversationTitle" } & EditValues<string>)
  | ({ field: "conversationBody" } & EditValues<string | null | undefined>)
  | ({ field: "seedOpinion" | "item"; id: string } & EditValues<
      string | undefined
    >)
  | ({ field: "itemOrder" } & EditValues<readonly string[]>)
  | ({ field: "surveyQuestion"; id: string } & EditValues<
      NonNullable<Settings["surveyConfig"]>["questions"][number]
    >)
  | ({ field: "comparisonMethod" } & EditValues<
      PrioritizationMethod | undefined
    >)
  | ({ field: "votingPresentation" } & EditValues<
      Mapping["votingPresentation"]
    >)
  | ({ field: "preferredOpinionGroupCount" } & EditValues<
      Mapping["preferredOpinionGroupCount"]
    >)
  | ({
      field:
        | "aiLabelingEnabled"
        | "allowParticipantStatements"
        | "allowOpposition"
        | "allowNewResponses"
        | "closeSourceOnPublish";
    } & EditValues<boolean | undefined>)
  | ({ field: "responseSetup" } & EditValues<
      Pick<Gathering["change"], "responseFormat" | "seedGatheringResponses">
    >)
  | ({ field: "responseVisibility" } & EditValues<
      Gathering["change"]["responseVisibility"]
    >)
  | ({ field: "communityResultsVisibility" } & EditValues<
      Gathering["change"]["communityResultsVisibility"]
    >)
  | ({ field: "languageChoice" } & EditValues<
      Gathering["change"]["languageChoice"]
    >)
  | {
      [K in keyof Settings]-?: { field: K } & EditValues<Settings[K]>;
    }[keyof Settings];

type Restriction = "removed" | "identity" | "privacy";
type Decision = Field & {
  /** Canonical comparison only; never replace the displayed or submitted input. */
  comparison?: EditValues<unknown>;
  mineUnavailable?: Restriction;
};
export type DraftEditConflict = Field & {
  key: string;
  mineUnavailable?: Restriction;
};
type Block =
  | "scope"
  | "older-read"
  | "identity"
  | "unsupported"
  | "source"
  | "email-permission"
  | "email-verification"
  | "contact"
  | "response-setup";
export type DraftReview<Changes> =
  | { kind: "blocked"; reason: Block }
  | { kind: "satisfied" }
  | { kind: "ready"; expectedRevision: number; changes: Changes }
  | {
      kind: "conflict";
      conflicts: readonly DraftEditConflict[];
      resolve: (
        choices: ReadonlyMap<string, EditChoice>,
      ) => DraftReview<Changes>;
    };

export interface Decisions {
  keepMine: (decision: Decision | undefined) => boolean;
  block: (reason: Block) => void;
}

/** Callers retain the opening and proposal as immutable snapshots. No patch
 * escapes until every conflict from this particular comparison is answered. */
export function compareDraft<Changes extends object>({
  original,
  current,
  build,
  validate,
}: {
  original: Scope;
  current: Scope;
  build: (decisions: Decisions) => Changes;
  validate?: (changes: Changes) => Block | undefined;
}): DraftReview<Changes> {
  if (
    original.draftSlugId !== current.draftSlugId ||
    original.projectSlugId !== current.projectSlugId
  )
    return { kind: "blocked", reason: "scope" };
  if (current.revision < original.revision)
    return { kind: "blocked", reason: "older-read" };
  const expectedRevision = current.revision;

  function review(
    choices?: ReadonlyMap<string, EditChoice>,
  ): DraftReview<Changes> {
    const conflicts: DraftEditConflict[] = [];
    let blocked: Block | undefined;
    const changes = build({
      block(reason) {
        blocked ??= reason;
      },
      keepMine(decision) {
        if (!decision) return false;
        const { comparison, ...value } = decision;
        const outcome = compareEdit<unknown>(comparison ?? value);
        if (outcome === "current") return false;
        if (outcome === "mine" && !value.mineUnavailable) return true;
        const key = "id" in value ? `${value.field}:${value.id}` : value.field;
        conflicts.push({ key, ...value });
        return !value.mineUnavailable && choices?.get(key) === "mine";
      },
    });
    if (blocked) return { kind: "blocked", reason: blocked };
    if (
      conflicts.some(({ key, mineUnavailable }) => {
        const choice = choices?.get(key);
        return choice !== "current" && (choice !== "mine" || !!mineUnavailable);
      })
    ) {
      return { kind: "conflict", conflicts, resolve: review };
    }
    if (!Object.keys(changes).length) return { kind: "satisfied" };
    const reason = validate?.(changes);
    if (reason) return { kind: "blocked", reason };
    return { kind: "ready", expectedRevision, changes };
  }
  return review();
}

/** An omitted SDK patch field means untouched. A nullable override or body
 * explicitly set to null is an edit. Row deletions use their own operations. */
export function draftFields<Snapshot, Patch>({
  original,
  current,
  mine,
}: DraftEdits<Snapshot, Patch>) {
  return function field<K extends keyof Snapshot & keyof Patch>(
    key:
      K | { field: K; normalize: (value: Snapshot[K] | Patch[K]) => unknown },
  ) {
    const field = typeof key === "object" ? key.field : key;
    const value = mine[field];
    if (value === undefined) return;
    const values = {
      field,
      original: original[field],
      current: current[field],
      mine: value,
    };
    return typeof key === "object"
      ? {
          ...values,
          comparison: comparedBy<Snapshot[K] | Patch[K]>({
            ...values,
            normalize: key.normalize,
          }),
        }
      : values;
  };
}

export function comparedBy<T>({
  original,
  current,
  mine,
  normalize,
}: EditValues<T> & { normalize: (value: T) => unknown }) {
  return {
    original: normalize(original),
    current: normalize(current),
    mine: normalize(mine),
  };
}
