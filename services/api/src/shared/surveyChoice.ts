/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import type { SurveyGeography } from "./surveyGeography.js";

export function isValidSurveySelection({
    selected,
    available,
    minSelections,
    maxSelections,
}: {
    selected: readonly string[];
    available: readonly string[];
    minSelections: number;
    maxSelections?: number;
}): boolean {
    if (
        selected.length < minSelections ||
        (maxSelections !== undefined && selected.length > maxSelections) ||
        new Set(selected).size !== selected.length
    ) {
        return false;
    }
    const options = new Set(available);
    return selected.every((option) => options.has(option));
}
interface ChoiceRules {
    geography?: SurveyGeography;
    multiple?: boolean;
    minSelections: number;
    maxSelections?: number;
}

export function isSingleChoice(rules: ChoiceRules) {
    return (
        rules.multiple !== true &&
        rules.minSelections === 1 &&
        rules.maxSelections === 1
    );
}

interface EditableQuestion {
    questionSlugId?: string;
    questionText: string;
    isRequired: boolean;
    textChangeIsSemantic?: boolean;
    constraints: ChoiceRules;
    options: readonly {
        optionSlugId?: string;
        optionText: string;
        allowsText?: boolean;
        textChangeIsSemantic?: boolean;
    }[];
}

export function surveyImpact({
    scope,
    previous,
    next,
}: {
    scope: "project" | "conversation";
    previous: readonly EditableQuestion[];
    next: readonly EditableQuestion[];
}) {
    const originals = new Map(previous.map((q) => [q.questionSlugId, q]));
    const required: string[] = [];
    const optional: string[] = [];
    const removed: string[] = [];
    const clearedWriteIns: string[] = [];
    for (const question of next) {
        const id = question.questionSlugId;
        const original = id ? originals.get(id) : undefined;
        const edit = surveyQuestionEdit({ previous: original, next: question });
        if (edit.affectsVotes) required.push(question.questionText);
        else if (edit.askAgain) optional.push(question.questionText);
        if (!original) continue;
        originals.delete(id);
        const retained = new Map(
            question.options.map((option) => [option.optionSlugId, option]),
        );
        for (const option of original.options) {
            const updated = retained.get(option.optionSlugId);
            const label = `${original.questionText} — ${option.optionText}`;
            if (!updated) removed.push(label);
            if (option.allowsText && (!updated || updated.allowsText === false))
                clearedWriteIns.push(label);
        }
    }
    for (const question of originals.values()) {
        removed.push(question.questionText);
        if (scope === "conversation" && !next.length) continue;
        for (const option of question.options)
            if (option.allowsText)
                clearedWriteIns.push(
                    `${question.questionText} — ${option.optionText}`,
                );
    }
    return { required, optional, removed, clearedWriteIns };
}

export type SurveyImpact = ReturnType<typeof surveyImpact>;

function geographicMeaning(spec: SurveyGeography | undefined) {
    if (!spec?.resolved) return spec;
    return {
        edition: spec.edition,
        coverage: spec.coverage,
        resolved: spec.resolved,
        outside: spec.outside,
    };
}

export function surveyQuestionEdit({
    previous,
    next,
}: {
    previous: EditableQuestion | undefined;
    next: EditableQuestion;
}) {
    const constraintsChanged =
        !previous ||
        JSON.stringify(previous.constraints.geography) !==
            JSON.stringify(next.constraints.geography) ||
        isSingleChoice(previous.constraints) !==
            isSingleChoice(next.constraints) ||
        previous.constraints.minSelections !== next.constraints.minSelections ||
        previous.constraints.maxSelections !== next.constraints.maxSelections;
    const options = new Map(
        previous?.options.map((o) => [o.optionSlugId, o.optionText]),
    );
    const meaningChanged =
        !previous ||
        (constraintsChanged &&
            (!previous.constraints.geography?.resolved ||
                !next.constraints.geography?.resolved ||
                JSON.stringify(
                    geographicMeaning(previous.constraints.geography),
                ) !==
                    JSON.stringify(
                        geographicMeaning(next.constraints.geography),
                    ))) ||
        (next.textChangeIsSemantic === true &&
            previous.questionText !== next.questionText) ||
        previous.options.length !== next.options.length ||
        next.options.some(
            (o) =>
                !o.optionSlugId ||
                !options.has(o.optionSlugId) ||
                (o.textChangeIsSemantic === true &&
                    options.get(o.optionSlugId) !== o.optionText),
        );
    const askAgain =
        meaningChanged || (next.isRequired && !previous.isRequired);
    return {
        constraintsChanged,
        meaningChanged,
        askAgain,
        affectsVotes: askAgain && next.isRequired,
    };
}
