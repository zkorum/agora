import { vi } from "vitest";
import type { VoteBuffer } from "../../src/service/voteBuffer.js";

export function createVoteBufferMock() {
    return {
        add: vi.fn<VoteBuffer["add"]>().mockResolvedValue(undefined),
        hasBlockingVotes: vi
            .fn<VoteBuffer["hasBlockingVotes"]>()
            .mockResolvedValue(false),
        flush: vi.fn<VoteBuffer["flush"]>().mockResolvedValue(undefined),
        shutdown: vi.fn<VoteBuffer["shutdown"]>().mockResolvedValue(undefined),
    } satisfies VoteBuffer;
}
