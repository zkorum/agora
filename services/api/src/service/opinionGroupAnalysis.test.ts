import { describe, expect, it } from "vitest";
import {
    buildAnalysisDescriptionReadiness,
    shouldUseSystemDescriptions,
} from "./analysisDescriptionReadiness.js";
import {
    resolveAnalysisView,
    getRequestedAnalysisView,
    type SnapshotCandidateOption,
} from "./opinionGroupAnalysis.js";

function candidate(
    overrides: Partial<SnapshotCandidateOption>,
): SnapshotCandidateOption {
    return {
        candidateId: 1,
        groupCount: 2,
        selectionScore: 0.8,
        silhouetteScore: 0.7,
        balanceScore: 0.9,
        ...overrides,
    };
}

describe("analysis view snapshot defaults", () => {
    it("defaults omitted view to facilitator preference", () => {
        expect(
            getRequestedAnalysisView({
                analysisView: undefined,
            }),
        ).toBe("facilitator_preference");
    });
    it("preserves explicit requests before canonical snapshot fallback", () => {
        expect(
            getRequestedAnalysisView({
                analysisView: "3",
            }),
        ).toBe("3");
    });
});

describe("analysis description readiness", () => {
    it("does not retry when AI labeling is disabled", () => {
        const readiness = buildAnalysisDescriptionReadiness({
            aiLabelingEnabled: false,
            requestedLocale: "fr",
            englishStatus: "pending",
            englishExpected: true,
            requestedStatus: "pending",
            requestedExpected: true,
        });

        expect(readiness.english.expected).toBe(false);
        expect(readiness.requested.expected).toBe(false);
        expect(
            shouldUseSystemDescriptions({
                aiLabelingEnabled: false,
                requestedLocale: "fr",
                englishStatus: "ready",
                englishExpected: true,
                requestedStatus: "ready",
                requestedExpected: true,
            }),
        ).toBe(false);
    });

    it("only blocks system descriptions while expected English labels are pending", () => {
        expect(
            shouldUseSystemDescriptions({
                aiLabelingEnabled: true,
                requestedLocale: "fr",
                englishStatus: "pending",
                englishExpected: true,
                requestedStatus: "pending",
                requestedExpected: true,
            }),
        ).toBe(false);
        expect(
            shouldUseSystemDescriptions({
                aiLabelingEnabled: true,
                requestedLocale: "fr",
                englishStatus: "pending",
                englishExpected: false,
                requestedStatus: "pending",
                requestedExpected: true,
            }),
        ).toBe(true);
    });

    it("tracks requested locale status independently from English", () => {
        const readiness = buildAnalysisDescriptionReadiness({
            aiLabelingEnabled: true,
            requestedLocale: "fr",
            englishStatus: "ready",
            englishExpected: true,
            requestedStatus: "pending",
            requestedExpected: true,
        });

        expect(readiness.english).toEqual({ expected: true, status: "ready" });
        expect(readiness.requested).toEqual({
            expected: true,
            status: "pending",
        });
    });
});

describe("analysis view selection", () => {
    it("marks unavailable fixed group counts as unavailable when variants are enabled", () => {
        const systemCandidate = candidate({
            candidateId: 22,
            groupCount: 2,
        });

        const {
            viewState: { options },
        } = resolveAnalysisView({
            preferredGroupCount: null,
            candidates: [systemCandidate],
            requestedView: "auto",
        });

        expect(options.find((option) => option.view === "2")).toMatchObject({
            status: "recommended",
            candidate: {
                candidateId: 22,
            },
        });
        expect(options.find((option) => option.view === "3")).toMatchObject({
            status: "unavailable",
            groupCount: 3,
            reason: "fixed_group_count_unavailable",
        });
    });

    it("keeps defaults pinned and fixed group counts numeric", () => {
        const systemCandidate = candidate({
            candidateId: 33,
            groupCount: 3,
            selectionScore: 0.95,
        });

        const { viewState } = resolveAnalysisView({
            preferredGroupCount: 4,
            candidates: [
                candidate({
                    candidateId: 22,
                    groupCount: 2,
                    selectionScore: 0.4,
                }),
                systemCandidate,
                candidate({
                    candidateId: 44,
                    groupCount: 4,
                    selectionScore: 0.8,
                }),
            ],
            requestedView: "facilitator_preference",
        });
        expect(viewState.resolvedCandidateId).toBe(44);
        const { options } = viewState;
        expect(options.map((option) => option.view)).toEqual([
            "facilitator_preference",
            "auto",
            "2",
            "3",
            "4",
            "5",
            "6",
        ]);
        expect(options[0]).toMatchObject({
            view: "facilitator_preference",
            status: "available",
            resolvesToView: "4",
            candidate: {
                groupCount: 4,
                assessment: {
                    selectionScore: 0.8,
                },
            },
        });
    });

    it("keeps facilitator preference pointing to preferred count when unavailable", () => {
        const systemCandidate = candidate({
            candidateId: 33,
            groupCount: 3,
            selectionScore: 0.95,
        });

        const { viewState } = resolveAnalysisView({
            preferredGroupCount: 5,
            candidates: [systemCandidate],
            requestedView: "facilitator_preference",
        });
        expect(viewState).toMatchObject({
            resolvedBy: "facilitator_fallback",
            resolvedCandidateId: 33,
        });
        expect(
            viewState.options.find(
                (option) => option.view === "facilitator_preference",
            ),
        ).toMatchObject({
            view: "facilitator_preference",
            status: "unavailable",
            reason: "fixed_group_count_unavailable",
            groupCount: 5,
            resolvesToView: "5",
        });
    });

    it("uses discouraged only for candidate-backed options", () => {
        const discouragedCandidate = candidate({
            candidateId: 22,
            groupCount: 2,
            selectionScore: 0.4,
        });
        const systemCandidate = candidate({
            candidateId: 33,
            groupCount: 3,
            selectionScore: 0.8,
        });

        const {
            viewState: { options },
        } = resolveAnalysisView({
            preferredGroupCount: null,
            candidates: [discouragedCandidate, systemCandidate],
            requestedView: "2",
        });

        expect(options.find((option) => option.view === "2")).toMatchObject({
            status: "discouraged",
            candidate: {
                candidateId: 22,
            },
        });
    });

    it("excludes unscored candidates without falling back for a fixed count", () => {
        const selection = resolveAnalysisView({
            candidates: [
                candidate({ groupCount: 2, selectionScore: 0.8 }),
                candidate({ groupCount: 3, selectionScore: null }),
                candidate({ groupCount: 4, selectionScore: 0.6 }),
            ],
            preferredGroupCount: 2,
            requestedView: "3",
        });
        expect(selection.displayableGroupCounts).toEqual([2, 4]);
        expect(selection.candidate).toBeUndefined();
        expect(selection.viewState.resolvedBy).toBe("unavailable_fixed_count");
    });
});
