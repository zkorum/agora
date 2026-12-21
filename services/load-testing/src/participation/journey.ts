import type { PostApiV1VoteCastData } from "../../../app/src/lib/api/generated/types.gen.ts";
import {
    zPostApiV1ConversationParticipantOnboardingConsentSaveResponse as consentSave,
    zPostApiV1ConversationParticipantComparisonsChangeResponse as comparisonChange,
    zPostApiV1ConversationParticipantComparisonsReadResponse as comparisons,
    zPostApiV1ConversationParticipantGatheringReadResponse as gathering,
    zPostApiV1ConversationParticipantGatheringSaveResponse as gatheringSave,
    zPostApiV1ConversationParticipantMappingVotesResponse as mappingVotes,
    zPostApiV1ConversationParticipantOnboardingStatusResponse as status,
    zPostApiV1ConversationParticipantOnboardingSurveyReadResponse as survey,
    zPostApiV1ConversationParticipantOnboardingSurveySaveResponse as answer,
    zPostApiV1ConversationParticipantQvReadResponse as ballot,
    zPostApiV1ConversationParticipantGatheringReportResponse as form,
    zPostApiV1OpinionFetchPageResponse as opinions,
    zPostApiV1OpinionNextUnansweredResponse as nextOpinion,
    zPostApiV1PrioritizationQvSaveResponse as saveBallot,
    zPostApiV1ProjectParticipantPageFetchResponse as projectPage,
    zPostApiV1VoteCastResponse as vote,
} from "../../../app/src/lib/api/generated/zod.gen.ts";
import { itinerary, type Activity, type Plan } from "./plan.ts";
import { lostReply, type Post } from "./client.ts";
import {
    comparisonBudget,
    createRankingVoter,
} from "../utils/rankingStrategies.ts";

interface Journey {
    plan: Plan;
    index: number;
    post: Post;
    wait: (seconds: number) => Promise<void> | void;
    confirmed: (method: Activity["method"], elapsed: number) => void;
}
type Visit = Journey & Activity & { preference: number; anonymous: boolean };
const participant = "conversation/participant";

// Only an uncertain submission may proceed without a response. Each caller
// must then confirm its own intent through the authorized read below.
async function submit<T>(write: Promise<T>) {
    try {
        return await write;
    } catch (error) {
        if (error !== lostReply) throw error;
        return undefined;
    }
}

async function enter({
    post,
    conversationSlugId,
    preference,
    anonymous,
}: Visit) {
    const target = { conversationSlugId };
    const readGate = async () =>
        await post(`${participant}/onboarding/status`, target, status);
    let gate = await readGate();
    if (
        gate.status === "onboarding_required" &&
        gate.nextStep.kind === "email_updates"
    ) {
        const saved = await post(
            `${participant}/onboarding/consent/save`,
            {
                scope: gate.nextStep.scope,
                conversationSlugId,
                enabled: true,
            },
            consentSave,
        );
        if (!saved.saved) throw new Error("Email preference rejected");
        anonymous = false;
        gate = saved.participationStatus;
    }
    if (gate.status === "ready") return anonymous;
    if (
        gate.status !== "onboarding_required" ||
        gate.nextStep.kind !== "survey"
    )
        throw new Error("Unexpected participation gate");
    const path = `${participant}/onboarding/survey`;
    const data = await post(
        `${path}/read`,
        { ...target, scopedRevision: true },
        survey,
    );
    if (!data.success) throw new Error("Survey unavailable");
    let reviewToken = anonymous ? undefined : data.reviewToken;
    for (const q of data.questions.filter(
        (q) => q.isMissingRequired || q.isStale,
    )) {
        const saved: ReturnType<typeof answer.parse> = await post(
            `${path}/save`,
            {
                ...target,
                questionSlugId: q.questionSlugId,
                expectedQuestionSemanticVersion: q.currentSemanticVersion,
                knownSurveyRevision: data.currentRevision,
                reviewToken,
                answer: {
                    questionType: "choice",
                    optionSlugIds: [
                        q.options[preference % q.options.length].optionSlugId,
                    ],
                },
            },
            answer,
        );
        if (!saved.saved) throw new Error("Survey answer rejected");
        reviewToken = saved.reviewToken;
    }
    if ((await readGate()).status !== "ready")
        throw new Error("Survey did not satisfy participation requirements");
    return false;
}

async function mapping({
    post,
    conversationSlugId,
    plan,
    preference,
    wait,
    confirmed,
}: Visit) {
    const target = { conversationSlugId };
    const page = plan.perTurn
        ? undefined
        : await post(
              "opinion/fetch-page",
              { ...target, filter: "new", cursor: null },
              opinions,
          );
    const sessionId = crypto.randomUUID();
    const choices: PostApiV1VoteCastData["body"][] = [];
    const start = Date.now();
    for (let i = 0; i < plan.steps; i++) {
        let item = page?.items.at(i);
        if (!page) {
            const next = await post(
                "opinion/next-unanswered",
                {
                    ...target,
                    order: "discover",
                    excludedOpinionSlugIds: choices.map(
                        (choice) => choice.opinionSlugId,
                    ),
                },
                nextOpinion,
            );
            if (next.status === "caught_up") break;
            item = next.opinion;
            if (i > 0) await checkAdmission({ post, conversationSlugId });
        }
        if (!item) break;
        const choice = {
            opinionSlugId: item.opinionSlugId,
            sourceVersion: item.displayContent.sourceVersion,
            chosenOption:
                (i + (preference % 3)) % 3 === 0 ? "disagree" : "agree",
        } satisfies (typeof choices)[number];
        choices.push(choice);
        const result = await submit(
            post(
                "vote/cast",
                {
                    ...choice,
                    clientAction: { sessionId, sequence: i + 1 },
                },
                vote,
            ),
        );
        if (result && !result.success) throw new Error(result.reason);
    }
    if (!choices.length) throw new Error("No statements to vote on");
    // Admission is buffered. Check the batch, never replay a vote.
    for (const delay of [0.2, 0.6, 1.6, 3.2, 6.4]) {
        await wait(delay);
        const votes = await post(
            `${participant}/mapping/votes`,
            {
                ...target,
                opinionSlugIds: choices.map((c) => c.opinionSlugId),
            },
            mappingVotes,
        );
        if (
            choices.every((c) =>
                votes.some(
                    (v) =>
                        v.opinionSlugId === c.opinionSlugId &&
                        v.sourceVersion === c.sourceVersion &&
                        v.votingAction === c.chosenOption,
                ),
            )
        ) {
            confirmed("mapping", Date.now() - start);
            return;
        }
    }
    throw new Error("Unconfirmed Mapping choices");
}

// The first admission is already covered by enter(). Check subsequent turns
// without ever replaying a write or restarting onboarding mid-session.
async function checkAdmission({
    post,
    conversationSlugId,
}: Pick<Visit, "post" | "conversationSlugId">) {
    const gate = await post(
        `${participant}/onboarding/status`,
        { conversationSlugId },
        status,
    );
    if (gate.status !== "ready")
        throw new Error("Participation gate changed during voting");
}

async function compare({
    post,
    anonymous,
    conversationSlugId,
    method,
    plan,
    index,
    confirmed,
    wait,
}: Visit) {
    const path = `${participant}/comparisons`;
    const target = { conversationSlugId };
    // A brand-new device has no guest session until its first submission.
    let task = await post(
        `${path}/read`,
        target,
        comparisons,
        anonymous ? "public" : undefined,
    );
    // Fixture wording, unlike task order or generated slugs, is stable across runs.
    const itemOrder = task.items
        .map(({ slugId, displayContent }) => {
            if (displayContent.status !== "available")
                throw new Error("Missing comparison item");
            return { slugId, text: displayContent.content.content };
        })
        .sort((a, b) => (a.text < b.text ? -1 : a.text > b.text ? 1 : 0))
        .map((item) => item.slugId);
    const voter = {
        seed: plan.seed,
        strategy: plan.rankingStrategy,
        userIndex: index,
    };
    const choose = createRankingVoter({
        ...voter,
        itemOrder,
        majorityShare: 0.8,
        noiseRate: 0.1,
    });
    const budget = comparisonBudget({
        ...voter,
        maximum: plan.steps,
        dropoutRate: 0.5,
    });
    for (let i = 0; i < budget; i++) {
        const set = task.next;
        if (i && !set.length) return;
        if (set.length < 2 || method !== task.comparisonMethod)
            throw new Error("Invalid comparison task");
        if (plan.perTurn && i > 0)
            await checkAdmission({ post, conversationSlugId });
        const operationId = crypto.randomUUID();
        const start = Date.now();
        const result = await submit(
            post(
                `${path}/change`,
                {
                    ...target,
                    operationId,
                    comparisonMethod: method,
                    revision: task.revision,
                    position: task.answerCount,
                    discardCount: 0,
                    answer: choose({ candidateSet: set, comparisonIndex: i }),
                },
                comparisonChange,
            ),
        );
        if (result && !result.success) throw new Error(result.reason);
        task = await post(
            `${path}/read`,
            { ...target, operationId },
            comparisons,
        );
        if (!task.operationConfirmed) throw new Error("Unconfirmed comparison");
        confirmed(method, Date.now() - start);
        if (plan.pause) await wait(plan.pause);
    }
}

async function quadraticVoting({
    post,
    conversationSlugId,
    preference,
    confirmed,
}: Visit) {
    const path = `${participant}/qv/read`;
    const data = await post(path, { conversationSlugId }, ballot);
    if (!data.items.length || data.isClosed) throw new Error("QV unavailable");
    const item = data.items[preference % data.items.length];
    const commandId = crypto.randomUUID();
    const start = Date.now();
    const result = await submit(
        post(
            "prioritization/qv/save",
            {
                conversationSlugId,
                commandId,
                expectedViewerId: data.viewerId,
                expectedResponseRevision: data.response.revision,
                expectedStatementSetRevision: data.statementSetRevision,
                allocations: [
                    {
                        itemId: item.slugId,
                        sourceVersion: item.displayContent.sourceVersion,
                        votes: 2,
                    },
                ],
            },
            saveBallot,
        ),
    );
    if (result && !result.success) throw new Error(result.reason);
    // The successful save already contains this ballot. Only recover a lost
    // reply with a fresh read, as the browser does.
    const recovered = result
        ? undefined
        : await post(path, { conversationSlugId, commandId }, ballot);
    const response = result?.response ?? recovered?.response;
    if (
        (recovered &&
            recovered.confirmedRevision !== data.response.revision + 1) ||
        response?.revision !== data.response.revision + 1 ||
        !response.saved?.allocations.some(
            (a) =>
                a.itemId === item.slugId &&
                a.sourceVersion === item.displayContent.sourceVersion &&
                a.votes === 2,
        )
    )
        throw new Error("Unconfirmed QV ballot");
    confirmed("qv", Date.now() - start);
}

async function contribute({
    post,
    conversationSlugId,
    preference,
    index,
    confirmed,
}: Visit) {
    const path = `${participant}/gathering`;
    const data = await post(`${path}/report`, { conversationSlugId }, form);
    const newSourceVersion = crypto.randomUUID();
    const proposal = [
        "Plant shade trees",
        "Improve lighting",
        "Add secure bike parking",
    ][preference % 3];
    const start = Date.now();
    const saved = await submit(
        post(
            `${path}/save`,
            {
                conversationSlugId,
                newSourceVersion,
                change: {
                    action: "submit",
                    answers: [
                        {
                            fieldId: data.responseFormat[0].fieldId,
                            value: `${proposal} near crossing ${String(index + 1)}`,
                        },
                    ],
                },
            },
            gatheringSave,
        ),
    );
    if (saved) {
        if (saved.sourceVersion !== newSourceVersion || !saved.isOwn)
            throw new Error("Unexpected Gathering response");
    } else {
        const check = await post(
            `${path}/read`,
            {
                conversationSlugId,
                outcome: { kind: "save", newSourceVersion },
            },
            gathering,
        );
        if (!check.confirmed) throw new Error("Unconfirmed Gathering response");
    }
    confirmed("gathering", Date.now() - start);
}

const participate = {
    mapping,
    gathering: contribute,
    qv: quadraticVoting,
    bws: compare,
    pairwise: compare,
};
export async function journey(input: Journey) {
    const { projects, preference } = itinerary(input);
    let anonymous = input.plan.startsAnonymous;
    for (const { projectSlug, activities } of projects) {
        await input.post(
            "project/participant/page/fetch",
            { projectAddress: projectSlug },
            projectPage,
        );
        for (const activity of activities) {
            const visit = { ...input, ...activity, preference, anonymous };
            visit.anonymous = await enter(visit);
            if (input.plan.pause) await input.wait(input.plan.pause);
            await participate[activity.method](visit);
            anonymous = false;
        }
    }
}
