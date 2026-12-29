import { generateRandomSlugId } from "@/shared/slugId.js";
import { organizationImageMaxBytes } from "@/shared/types/organization-profile.js";
import { saveProjectAttributionsRequest } from "@/shared/types/project-attributions.js";
import { createOrganizationProfileEditor } from "./organizationProfile.js";
import { createProjectAttributionEditor } from "./projectAttributions.js";
import { createProjectBannerEditor } from "./projectBanner.js";

type Editors = Parameters<typeof createProjectAttributionEditor>[0];

export async function importLegacyImage({
    editors,
    userId,
    target,
    expectedUrl,
    file,
    apply,
}: {
    editors: Editors;
    userId: string;
    target:
        | { organizationSlugId: string }
        | { projectSlugId: string; attributionSlugId?: string };
    expectedUrl: string;
    file: File;
    apply: boolean;
}) {
    if (!file.size || file.size > organizationImageMaxBytes)
        throw new Error("Invalid legacy image size");
    const upload = { assetSlugId: generateRandomSlugId(16), file };
    const change = {
        kind: "replace",
        assetSlugId: upload.assetSlugId,
    } as const;
    if ("organizationSlugId" in target) {
        const editor = createOrganizationProfileEditor({
            ...editors,
            origin: editors.mediaOrigin,
        });
        const scope = { userId, organizationSlugId: target.organizationSlugId };
        const current = await editor.get(scope);
        if (current.logo?.url !== expectedUrl || "assetSlugId" in current.logo)
            throw new Error("Legacy organization logo changed");
        if (!apply) return;
        await editor.upload({ ...scope, ...upload, purpose: "logo" });
        await editor.save({
            userId,
            input: {
                ...target,
                expectedRevision: current.revision,
                logo: change,
            },
        });
        return;
    }
    const { projectSlugId, attributionSlugId } = target;
    const scope = { projectSlugId, userId };
    if (!attributionSlugId) {
        const editor = createProjectBannerEditor(editors);
        const current = await editor.read(scope);
        if (current.banner?.assetSlugId || current.banner?.url !== expectedUrl)
            throw new Error("Legacy banner changed");
        if (!apply) return;
        await editor.upload({ ...scope, ...upload });
        await editor.save({
            userId,
            input: {
                projectSlugId,
                expectedRevision: current.revision,
                change,
            },
        });
        return;
    }
    const editor = createProjectAttributionEditor(editors);
    const current = await editor.read(scope);
    const selected = current.attributions.find(
        (entry) => entry.attributionSlugId === attributionSlugId,
    );
    if (
        selected?.source !== "external" ||
        selected.imageAssetSlugId ||
        selected.imageUrl !== expectedUrl
    )
        throw new Error("Legacy external logo changed");
    const input = saveProjectAttributionsRequest.parse({
        projectSlugId,
        expectedRevision: current.revision,
        attributions: current.attributions.map((entry) => {
            if (entry.source === "organization") {
                const { source, organizationSlugId, attributionSlugId, role } =
                    entry;
                return { source, organizationSlugId, attributionSlugId, role };
            }
            const {
                imageUrl: _url,
                imageAssetSlugId: _asset,
                ...credit
            } = entry;
            return entry === selected
                ? { ...credit, imageChange: change }
                : credit;
        }),
    });
    if (!apply) return;
    await editor.upload({ ...scope, ...upload });
    await editor.save({ userId, input });
}
