export function returnedRow<Row extends object>(rows: readonly Row[]): Row {
    const row = rows.at(0);
    if (rows.length !== 1 || !row)
        throw new Error("Expected a survey write to return exactly one row");
    return row;
}
