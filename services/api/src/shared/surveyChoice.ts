/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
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
        textChangeIsSemantic?: boolean;
    }[];
}

export function surveyImpact({
    previous,
    next,
}: {
    previous: readonly EditableQuestion[];
    next: readonly EditableQuestion[];
}) {
    const originals = new Map(previous.map((q) => [q.questionSlugId, q]));
    const required: string[] = [];
    const optional: string[] = [];
    const removed: string[] = [];
    for (const question of next) {
        const id = question.questionSlugId;
        const original = id ? originals.get(id) : undefined;
        const edit = surveyQuestionEdit({ previous: original, next: question });
        if (edit.affectsVotes) required.push(question.questionText);
        else if (edit.askAgain) optional.push(question.questionText);
        if (!original) continue;
        originals.delete(id);
        const retained = new Set(question.options.map((o) => o.optionSlugId));
        for (const option of original.options)
            if (!retained.has(option.optionSlugId))
                removed.push(`${original.questionText} — ${option.optionText}`);
    }
    for (const question of originals.values()) removed.push(question.questionText);
    return { required, optional, removed };
}

export type SurveyImpact = ReturnType<typeof surveyImpact>;

export function surveyQuestionEdit({
    previous,
    next,
}: {
    previous: EditableQuestion | undefined;
    next: EditableQuestion;
}) {
    const constraintsChanged =
        !previous ||
        isSingleChoice(previous.constraints) !==
            isSingleChoice(next.constraints) ||
        previous.constraints.minSelections !== next.constraints.minSelections ||
        previous.constraints.maxSelections !== next.constraints.maxSelections;
    const options = new Map(
        previous?.options.map((o) => [o.optionSlugId, o.optionText]),
    );
    const meaningChanged =
        !previous ||
        constraintsChanged ||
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
        meaningChanged || (next.isRequired && !previous?.isRequired);
    return {
        constraintsChanged,
        meaningChanged,
        askAgain,
        affectsVotes: askAgain && next.isRequired,
    };
}
