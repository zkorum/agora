import { createHash } from "node:crypto";
import type {
    LocalizedContentDisplayMode,
    LocalizedContentTranslationStatus,
} from "@/shared/types/zod.js";

// Project text can be edited in place. The content UUID alone is not a revision.
export function projectTranslationRevision(source: {
    publicId: string;
    title: string;
    subtitle: string | null;
    body: string | null;
}) {
    return createHash("sha256")
        .update(
            JSON.stringify([
                source.publicId,
                source.title,
                source.subtitle,
                source.body,
            ]),
        )
        .digest("hex");
}

export function readingTranslationControl<T>({
    display,
    sourceVersion,
    alternate,
}: {
    display: {
        mode?: LocalizedContentDisplayMode;
        translationControl: {
            status: LocalizedContentTranslationStatus;
        } | null;
    };
    sourceVersion: string;
    alternate: T | undefined;
}) {
    if (!display.mode || !display.translationControl) return undefined;
    return {
        sourceVersion,
        mode: display.mode,
        status: display.translationControl.status,
        alternate,
    };
}
