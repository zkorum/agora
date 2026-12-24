import { isDeepStrictEqual } from "node:util";
import { areas, type Area, type VerifiedArchive } from "./archive.js";

export type Change =
    | { kind: "added" | "modified"; row: Area }
    | { kind: "removed"; code: string };

export interface Editions {
    previous?: VerifiedArchive;
    archive: VerifiedArchive;
}

export async function* changes({
    previous,
    archive,
}: Editions): AsyncGenerator<Change> {
    const old = previous && areas(previous);
    try {
        let prior = (await old?.next())?.value;
        for await (const row of areas(archive)) {
            while (prior && prior.code < row.code) {
                yield { kind: "removed", code: prior.code };
                prior = (await old?.next())?.value;
            }
            if (prior?.code !== row.code) {
                yield { kind: "added", row };
            } else {
                if (!isDeepStrictEqual(prior, row))
                    yield { kind: "modified", row };
                prior = (await old?.next())?.value;
            }
        }
        while (prior) {
            yield { kind: "removed", code: prior.code };
            prior = (await old?.next())?.value;
        }
    } finally {
        await old?.return(undefined);
    }
}

export async function preview(editions: Editions) {
    const counts = { added: 0, modified: 0, removed: 0 };
    for await (const change of changes(editions)) counts[change.kind]++;
    return {
        ...counts,
        unchanged: editions.archive.areaCount - counts.added - counts.modified,
    };
}
