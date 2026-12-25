/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import type { z } from "zod";
import type { Dto } from "./types/dto.js";

const FALLBACK_GRACE_MS = 700;
const TRANSLATING_GRACE_MS = 2500;
export const OPINION_GROUP_TRANSLATION_CHECK_MS = 450;
export const OPINION_GROUP_DESCRIPTION_FEEDBACK_MS = 30_000;

type OpinionGroupLabel = z.infer<typeof Dto.analysisFrameGroupLabel>;

function fallbackKey({
    scope,
    label,
}: {
    scope: string;
    label: OpinionGroupLabel;
}) {
    return JSON.stringify([scope, label.aiLabel, label.aiSummary]);
}

export function createOpinionGroupFallbackGrace(revealed: Set<string>) {
    let waiting: { scope: string; start: number; checked: boolean } | undefined;

    function hidden({
        scope,
        label,
    }: {
        scope: string;
        label: OpinionGroupLabel;
    }) {
        return (
            label.isEnglishFallback === true &&
            label.translationState !== "failed" &&
            !revealed.has(fallbackKey({ scope, label }))
        );
    }

    function observe({
        scope,
        labels,
        check,
        unavailable = false,
    }: {
        scope: string;
        labels: Readonly<Record<string, OpinionGroupLabel | undefined>>;
        check?: () => void;
        unavailable?: boolean;
    }) {
        const pending = new Map<string, number>();
        let needsCheck = false;
        const now = Date.now();
        const current =
            waiting?.scope === scope
                ? waiting
                : { scope, start: now, checked: false };
        for (const label of Object.values(labels)) {
            if (!label?.isEnglishFallback) continue;
            const key = fallbackKey({ scope, label });
            if (revealed.has(key)) continue;
            const processing = label.translationState === "processing";
            const delay = processing ? TRANSLATING_GRACE_MS : FALLBACK_GRACE_MS;
            const remaining = current.start + delay - now;
            if (
                label.translationState === "failed" ||
                (unavailable && !processing) ||
                remaining <= 0
            ) {
                revealed.add(key);
                continue;
            }
            pending.set(key, remaining);
            needsCheck ||= !processing;
        }
        waiting = pending.size ? current : undefined;
        const timers: ReturnType<typeof setTimeout>[] = [];
        for (const [key, remaining] of pending) {
            timers.push(
                setTimeout(() => {
                    revealed.add(key);
                    pending.delete(key);
                    if (!pending.size && waiting === current)
                        waiting = undefined;
                }, remaining),
            );
        }
        if (check && needsCheck && !current.checked) {
            timers.push(
                setTimeout(
                    () => {
                        current.checked = true;
                        check();
                    },
                    Math.max(
                        0,
                        current.start +
                            OPINION_GROUP_TRANSLATION_CHECK_MS -
                            now,
                    ),
                ),
            );
        }
        return () => {
            for (const timer of timers) clearTimeout(timer);
        };
    }

    return { hidden, observe };
}

export type OpinionGroupDescriptionAttempt = number | "uncertain" | "retry";

export function opinionGroupDescriptionIntent({
    action,
    activated,
    attempt,
}: {
    action: "automatic" | "generate" | "pending";
    activated: boolean;
    attempt: OpinionGroupDescriptionAttempt | undefined;
}) {
    if (
        action === "pending" ||
        typeof attempt === "number" ||
        attempt === "uncertain"
    )
        return "check";
    if (attempt === "retry") return "retry";
    return action === "automatic" || activated ? "automatic" : "generate";
}
