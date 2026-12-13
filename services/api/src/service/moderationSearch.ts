import { ilike, sql, type SQLWrapper } from "drizzle-orm";
import { z } from "zod";
import { literalSearch } from "./explore/directory.js";

export type PublishedCounts = (counts: {
    visible: number;
    moderated: number;
    reported: number;
}) => void;

const ids = z.array(z.int());

function foldAccents(text: string) {
    return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

// A positive shortcut only: precomposed Latin letters can match without
// decomposing an entire document. Other scripts and decomposed accents still
// go through PostgreSQL's full fold on a miss.
const latinVariants = new Map<string, string>();
for (let code = 0xc0; code <= 0x24f; code++) {
    const letter = String.fromCharCode(code);
    const base = foldAccents(letter);
    if (/^[A-Za-z]$/.test(base))
        latinVariants.set(base, (latinVariants.get(base) ?? base) + letter);
}

// Keep the first page plus its lookahead from each count group. The union
// contains the whole first page even when visible and moved rows interleave.
export function searchPageIds({
    id,
    order,
    pageSize,
}: {
    id: SQLWrapper;
    order: SQLWrapper;
    pageSize: number;
}) {
    return sql`to_json((array_agg(${id} order by ${order}))[1:${pageSize + 1}])`.mapWith(
        (value) => ids.parse(value),
    );
}

export function publishedTotals(
    rows: readonly { decision: unknown; total: number; reported?: number }[],
) {
    let visible = 0;
    let moderated = 0;
    for (const row of rows) {
        if (row.decision === null) visible += row.total;
        else moderated += row.total;
    }
    return { visible, moderated, reported: rows.reduce((total,row)=>total+(row.reported??0),0) };
}

// Private drafts and older sources have no plain-text column. Search the
// normalized document's text, not its markup or link destinations.
export function matchesModerationText({
    search,
    text,
    html,
}: {
    search: string;
    text?: SQLWrapper;
    html?: SQLWrapper;
}) {
    const stripped =
        html &&
        sql`regexp_replace(regexp_replace(${html}, '</(p|li|div|h[1-6])>|<br[^>]*>', ' ', 'gi'), '<[^>]*>', '', 'g')`;
    const decoded =
        stripped &&
        sql`replace(replace(replace(replace(replace(replace(replace(
        ${stripped}, '&nbsp;', ' '), '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&')`;
    // Most submissions are one paragraph. Avoid parsing markup and entities
    // for this common case; nested formatting still uses the full projection.
    const readable =
        html &&
        decoded &&
        sql`case when ${html} ~ '^<p>[^<&]*</p>$'
        then substring(${html} from 4 for char_length(${html})-7) else ${decoded} end`;
    const source =
        text && readable
            ? sql`coalesce(${text}, ${readable})`
            : (text ?? readable);
    if (!source) throw new Error("Missing moderation search source");
    const needle = foldAccents(search).replace(/\s+/g, " ");
    if (!needle) return sql`false`;
    const folded = sql`regexp_replace(normalize(${source}, NFD), ${"[\u0300-\u036f]"}, '', 'g')`;
    const pattern = literalSearch(needle);
    if (needle.includes(" "))
        return ilike(
            sql`regexp_replace(${folded}, '[[:space:]]+', ' ', 'g')`,
            pattern,
        );
    // UTF-8 ASCII needs no decomposition. A literal hit for an already
    // decomposed word also survives folding; misses still need the full check.
    if (!text) return ilike(folded, pattern);
    let direct = sql``;
    if (/^[A-Za-z]{2,32}$/.test(needle)) {
        // Only letters enter this bounded pattern, never user regex syntax.
        const word = Array.from(needle, (letter) => {
            const variants = latinVariants.get(letter);
            return variants ? `[${variants}]` : letter;
        }).join("");
        direct = sql`when ${text} ~ ${word} then true`;
    } else if (/^[\p{L}\p{N}]+$/u.test(needle)) {
        direct = sql`when strpos(${text}, ${needle}) > 0 then true`;
    }
    return sql`case when octet_length(${text}) = char_length(${text}) then ${ilike(text, pattern)}
        ${direct}
        else ${ilike(folded, pattern)} end`;
}
