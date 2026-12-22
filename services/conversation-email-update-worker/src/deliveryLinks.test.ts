import { describe, expect, it } from "vitest";
import { EMAIL_TEMPLATE_VERSION } from "@/generated/email/render.js";
import { resolveDeliveryLinks, type DeliveryLinkRow } from "./deliveryLinks.js";

const origin = "https://previous.example";
const projectUrl = `${origin}/project/river/`;
const row: DeliveryLinkRow = {
    conversationId: 1,
    title: "Flood planning",
    slugId: "plan_01",
    listed: "listed",
    publicSlug: "river",
    isLegacyVueNoProject: false,
    conversationUrlSnapshot: `${projectUrl}conversation/plan_01/`,
};
const review = {
    sites: {
        siteBaseUrl: "https://current.example",
        previousSiteBaseUrl: origin,
    },
    templateVersion: EMAIL_TEMPLATE_VERSION,
    branding: {
        name: "River",
        palette: "blue",
        scopeKind: "project",
        projectUrl,
    },
    rows: [row],
} satisfies Parameters<typeof resolveDeliveryLinks>[0];

describe("delivery link safety", () => {
    it("keeps unlisted activity branding only while the project owns the address", () => {
        const snapshot = `${projectUrl}activity/plan_01/`;
        const resolve = (publicSlug: string | null) =>
            resolveDeliveryLinks({
                ...review,
                rows: [
                    {
                        ...row,
                        listed: "unlisted",
                        publicSlug,
                        conversationUrlSnapshot: snapshot,
                    },
                ],
            });
        expect(resolve("river")?.conversations[0].url).toBe(snapshot);
        expect(resolve("renamed")?.conversations[0].url).toBe(
            `${origin}/activity/plan_01/`,
        );
        expect(resolve(null)?.branding?.projectUrl).toBeUndefined();
    });

    it("checks permanent project links against the stable project ID", () => {
        const permanent = `${origin}/project/p_abcdefg/`;
        const resolve = (projectSlugId: string) =>
            resolveDeliveryLinks({
                ...review,
                branding: { ...review.branding, projectUrl: permanent },
                rows: [
                    {
                        ...row,
                        projectSlugId,
                        publicSlug: null,
                        conversationUrlSnapshot: `${origin}/activity/plan_01/`,
                    },
                ],
            });
        expect(resolve("abcdefg")?.branding?.projectUrl).toBe(permanent);
        expect(resolve("another")).toBeUndefined();
    });
    it("retains a current listed address on the reviewed origin", () => {
        expect(resolveDeliveryLinks(review)).toMatchObject({
            origin,
            branding: review.branding,
            conversations: [{ url: row.conversationUrlSnapshot }],
        });
    });

    it.each([
        { listed: "unlisted", publicSlug: "river" },
        { listed: "listed", publicSlug: "renamed" },
        { listed: "listed", publicSlug: null },
    ] as const)(
        "drops stale or private addresses: $listed / $publicSlug",
        (project) => {
            const links = resolveDeliveryLinks({
                ...review,
                rows: [
                    { ...row, ...project, includeLink: false },
                    {
                        ...row,
                        ...project,
                        conversationId: 2,
                        slugId: "other",
                        conversationUrlSnapshot: `${projectUrl}conversation/other/`,
                        includeLink: true,
                    },
                ],
            });
            expect(links?.branding?.projectUrl).toBeUndefined();
            expect(links?.conversations).toMatchObject([
                { conversationId: 1, includeLink: false },
                {
                    conversationId: 2,
                    includeLink: true,
                    url: `${origin}/conversation/other/`,
                },
            ]);
            expect(JSON.stringify(links)).not.toContain("/project/");
        },
    );

    it.each([
        null,
        `${origin}/conversation/wrong/`,
        `${projectUrl}conversation/plan_01/?next=elsewhere`,
        `${origin}/project/other/conversation/plan_01/`,
        `${origin}/project/river/../conversation/plan_01/`,
        `${origin}/manage/`,
        "https://user@previous.example/conversation/plan_01/",
        "https://other.example/conversation/plan_01/",
    ])(
        "rejects invalid frozen URLs even when hidden: %s",
        (conversationUrlSnapshot) => {
            expect(
                resolveDeliveryLinks({
                    ...review,
                    rows: [
                        {
                            ...row,
                            conversationUrlSnapshot,
                            listed: "unlisted",
                            includeLink: false,
                        },
                    ],
                }),
            ).toBeUndefined();
        },
    );

    it("never accepts a private invitation or arbitrary path as a reviewed project link", () => {
        for (const path of [
            "/project/p_abcdefg/",
            "/manage/",
            "/project/river/#fragment",
        ]) {
            expect(
                resolveDeliveryLinks({
                    ...review,
                    branding: { ...review.branding, projectUrl: origin + path },
                }),
            ).toBeUndefined();
        }
    });

    it.each([
        ["listed", false, "/project/river/conversation/plan_01/"],
        ["listed", true, "/conversation/plan_01/"],
        ["unlisted", false, "/conversation/plan_01/"],
    ] as const)(
        "reconstructs a missing legacy URL for %s, No Project: %s",
        (listed, isLegacyVueNoProject, path) => {
            const links = resolveDeliveryLinks({
                ...review,
                branding: undefined,
                templateVersion: null,
                rows: [
                    {
                        ...row,
                        conversationUrlSnapshot: null,
                        listed,
                        isLegacyVueNoProject,
                    },
                ],
            });
            expect(links?.conversations[0].url).toBe(
                `https://current.example${path}`,
            );
        },
    );
});
