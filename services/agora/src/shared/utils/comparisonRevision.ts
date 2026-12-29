/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import {
    createComparisonEngine,
    type ComparisonAnswer,
} from "./comparisonEngine.js";

export function planComparisonEdit({
    items,
    history,
    position,
    answer,
}: {
    items: readonly string[];
    history: readonly { position: number; answer: ComparisonAnswer }[];
    position: number;
    answer: ComparisonAnswer | null;
}) {
    const discardedPositions: number[] = [];
    let adjustedPosition = position;
    if (answer && history.some((entry) => entry.position === position)) {
        const engine = createComparisonEngine(items);
        engine.recordAnswer(answer);
        for (const entry of history) {
            if (entry.position === position) continue;
            if (engine.conflictsWith(entry.answer)) {
                discardedPositions.push(entry.position);
                if (entry.position < position) adjustedPosition--;
            } else {
                engine.recordAnswer(entry.answer);
            }
        }
    }
    return { position: adjustedPosition, discardedPositions };
}
