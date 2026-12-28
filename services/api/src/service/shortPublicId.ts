import { generateRandomSlugId } from "@/shared/slugId.js";

export async function insertWithShortPublicId<Row>(
    insert: (slugId: string) => Promise<Row[]>,
): Promise<Row> {
    for (let attempt = 0; attempt < 3; attempt++) {
        const [row] = await insert(generateRandomSlugId());
        if (row !== undefined) return row;
    }
    throw new Error("Could not allocate a unique public ID");
}
