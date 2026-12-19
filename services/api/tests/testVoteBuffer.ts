import {
    createVoteBuffer,
    readVoteBufferScope,
} from "../src/service/voteBuffer.js";
import type { VoteBufferInput } from "../src/service/voteBufferTypes.js";

export type TestVote = Omit<VoteBufferInput, "scope"> &
    Partial<Pick<VoteBufferInput, "scope">>;

// These fixtures bypass participant admission to exercise the buffer directly.
export function createTestVoteBuffer(
    options: Parameters<typeof createVoteBuffer>[0],
) {
    const buffer = createVoteBuffer(options);
    return {
        ...buffer,
        async add({ vote }: { vote: TestVote }) {
            const scope =
                vote.scope ??
                (await readVoteBufferScope({ db: options.db, vote }));
            if (!scope) return "conversation_closed" as const;
            return await buffer.add({ vote: { ...vote, scope } });
        },
    };
}
