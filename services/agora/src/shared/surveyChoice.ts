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
