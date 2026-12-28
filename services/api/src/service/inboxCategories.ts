import type { z } from "zod";
import type { Dto } from "@/shared/types/dto.js";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import type { readInboxSummaries } from "./inboxSummary.js";
import {
    inboxPageSize as pageSize,
    type readInboxEvents,
} from "./inboxEvents.js";
import { listRecipientOrganizationInvitations } from "./organizationInvitations.js";
import { listIncomingProjectOwnershipInvitations } from "./projectOwnershipInvitations.js";
import { emailOwnershipOffers } from "./projectOwnershipEmail.js";

type Page = z.infer<typeof Dto.fetchInboxResponse>;
type Invitation = NonNullable<Page["invitations"]>[number];
type Summary = Awaited<
    ReturnType<typeof readInboxSummaries>
>["summaries"][number];
type Selection = z.infer<typeof Dto.fetchInboxRequest>;

export async function inboxInvitations({
    db,
    userId,
}: {
    db: PostgresTransaction;
    userId: string;
}): Promise<Invitation[]> {
    const memberships = await listRecipientOrganizationInvitations({
        db,
        userId,
    });
    const direct = await listIncomingProjectOwnershipInvitations({
        db,
        userId,
    });
    const emailed = await emailOwnershipOffers({
        db,
        userId,
        list: "incoming",
    });
    return [
        ...memberships.map(
            (row): Invitation => ({
                kind: "membership",
                invitationSlugId: row.invitationSlugId,
                title: row.organizationName,
                expiresAt: row.expiresAt.toISOString(),
            }),
        ),
        ...[...direct, ...emailed].map(
            (row): Invitation => ({
                kind: "ownership",
                invitationSlugId: row.offerSlugId,
                title: row.projectTitle,
                projectSlugId: row.projectSlugId,
                subtitle:
                    "targetOrganization" in row
                        ? row.targetOrganization.name
                        : row.invitingOrganization.name,
                expiresAt: row.expiresAt.toISOString(),
            }),
        ),
    ];
}

export function unreadUpdates(
    rows: readonly { item: { isRead: boolean }; unreadInGroup?: number }[],
) {
    return rows.reduce(
        (total, row) => total + (row.unreadInGroup ?? Number(!row.item.isRead)),
        0,
    );
}

function updateCursor({
    item,
}: {
    item: { createdAt: string; slugId: string };
}) {
    return `u:${item.createdAt}:${item.slugId}`;
}

function summaryGroups<
    T extends {
        projectSlugId: string;
        item: { createdAt: string; slugId: string };
    },
>(summaries: T[]) {
    const groups = new Map<string, T[]>();
    for (const summary of summaries) {
        const id = summary.projectSlugId;
        const group = groups.get(id);
        if (group) group.push(summary);
        else groups.set(id, [summary]);
    }
    return [...groups]
        .map(([id, group]) => {
            group.sort(
                (a, b) =>
                    b.item.createdAt.localeCompare(a.item.createdAt) ||
                    (a.item.slugId < b.item.slugId ? 1 : -1),
            );
            return { id, group, time: group[0].item.createdAt };
        })
        .sort(
            (a, b) => b.time.localeCompare(a.time) || a.id.localeCompare(b.id),
        );
}

export function matchingSummaries({
    summaries,
    selection,
}: {
    summaries: Summary[];
    selection: Selection;
}) {
    const {
        projectSlugId,
        conversationSlugId,
        searchTypes = [],
        filter,
        unreadOnly,
    } = selection;
    return summaries.filter(({ item, projectSlugId: id, matchesSearch }) => {
        if (projectSlugId && projectSlugId !== id) return false;
        if (
            conversationSlugId &&
            conversationSlugId !== item.conversationSlugId
        )
            return false;
        if (unreadOnly && item.isRead) return false;
        const group =
            item.kind === "review"
                ? "moderation"
                : item.kind === "milestone"
                  ? "milestones"
                  : "contributions";
        if (filter && filter !== group) return false;
        if (matchesSearch) return true;
        if (item.kind !== "contributions")
            return searchTypes.includes(item.kind);
        const gathering = item.conversationType === "gathering";
        return (
            (item.count > 0 &&
                searchTypes.includes(
                    gathering ? "new_responses" : "new_statements",
                )) ||
            (item.updatedCount > 0 &&
                searchTypes.includes(
                    gathering ? "edited_responses" : "edited_statements",
                ))
        );
    });
}

export function selectInboxCategories({
    matching,
    invitations,
    selection,
    personalUnread,
    personalLength,
    events,
}: {
    matching: Summary[];
    invitations: Invitation[];
    selection: Selection;
    personalUnread: number;
    personalLength: number;
    events: Awaited<ReturnType<typeof readInboxEvents>>;
}) {
    const {
        projectSlugId,
        conversationSlugId,
        category,
        search,
        lastSlugId,
        searchTypes = [],
    } = selection;
    const pending = invitations
        .filter(
            (i) =>
                !conversationSlugId &&
                (!projectSlugId || i.projectSlugId === projectSlugId) &&
                (!search ||
                    searchTypes.includes(i.kind) ||
                    [i.title, i.subtitle].some((s) =>
                        s?.toLowerCase().includes(search.toLowerCase()),
                    )),
        )
        .sort(
            (a, b) =>
                a.expiresAt.localeCompare(b.expiresAt) ||
                a.invitationSlugId.localeCompare(b.invitationSlugId),
        );
    const reviews = summaryGroups(
        matching.filter((s) => s.item.kind === "review"),
    );
    const selectedEvents = events.filter(
        ({ source, item }) =>
            (!projectSlugId || projectSlugId === source?.projectSlugId) &&
            (!conversationSlugId ||
                conversationSlugId === source?.conversationSlugId) &&
            (!search ||
                searchTypes.includes(item.kind) ||
                [
                    source?.projectTitle,
                    source?.conversationTitle,
                    item.organizationName,
                ].some((title) =>
                    title?.toLowerCase().includes(search.toLowerCase()),
                )),
    );
    const personalEvents = selectedEvents.filter(
        (e) => e.item.category === "personal",
    );
    const updatesForProjects = [
        ...matching.filter((s) => s.item.kind !== "review"),
        ...selectedEvents.flatMap((e) =>
            e.item.category === "projects" && e.source
                ? [{ ...e, projectSlugId: e.source.projectSlugId }]
                : [],
        ),
    ];
    const projects = summaryGroups(updatesForProjects);
    const counts = {
        action: pending.length + reviews.length,
        personal: personalUnread + unreadUpdates(personalEvents),
        projects: unreadUpdates(updatesForProjects),
    };
    const moreCategories: NonNullable<Page["moreCategories"]> = [];
    if (counts.action > 3) moreCategories.push("action");
    if (personalLength + personalEvents.length > 3)
        moreCategories.push("personal");
    if (
        projectSlugId || conversationSlugId
            ? updatesForProjects.length > 3
            : projects.length > 2
    )
        moreCategories.push("projects");
    const actions = reviews.map(({ id, group }) => ({
        key: `r:${id}`,
        group,
    }));
    const updates = projects.map(({ id, group }) => ({
        key: `p:${id}`,
        group,
    }));
    function page<T extends { key: string }>(list: T[]) {
        const start = lastSlugId
            ? list.findIndex((entry) => entry.key === lastSlugId) + 1
            : 0;
        const entries = list.slice(start, start + pageSize);
        return {
            entries,
            nextCursor:
                start + entries.length < list.length
                    ? entries.at(-1)?.key
                    : undefined,
        };
    }
    const actionPage = page(actions);
    const projectPage = page(updates);
    const actionRows =
        category === "all"
            ? actions.slice(0, Math.max(0, 3 - pending.length))
            : category === "action"
              ? actionPage.entries
              : [];
    const projectRows =
        category === "all"
            ? updates.slice(0, 2)
            : category === "projects"
              ? projectPage.entries
              : [];
    const scoped = projectSlugId ?? conversationSlugId;
    function projectUpdates(group: typeof updatesForProjects) {
        const start =
            scoped && lastSlugId
                ? group.findIndex((row) => updateCursor(row) < lastSlugId)
                : 0;
        const entries = start < 0 ? [] : group.slice(start, start + pageSize);
        const end = entries.at(-1);
        return {
            entries,
            nextCursor:
                end && start + entries.length < group.length
                    ? updateCursor(end)
                    : undefined,
        };
    }
    const cards = projectRows.map(({ group }) => ({
        projectSlugId: group[0].projectSlugId,
        unreadCount: unreadUpdates(group),
        ...projectUpdates(group),
    }));
    const selectedProjects = cards.flatMap(({ entries }) =>
        scoped && category === "all" ? entries.slice(0, 3) : entries,
    );
    return {
        projectPreviews: scoped
            ? undefined
            : cards.map(({ projectSlugId, unreadCount, nextCursor }) => ({
                  projectSlugId,
                  unreadCount,
                  nextCursor,
              })),
        counts,
        moreCategories,
        invitations:
            category === "all"
                ? pending.slice(0, 3)
                : category === "action" && !lastSlugId
                  ? pending
                  : [],
        summaries: [
            ...actionRows.flatMap((r) => r.group),
            ...selectedProjects.filter((s) => "position" in s),
        ],
        events: [
            ...(category === "all" || category === "personal"
                ? personalEvents
                : []),
            ...selectedProjects.filter((e) => "source" in e),
        ],
        nextCursor:
            category === "action"
                ? actionPage.nextCursor
                : scoped
                  ? cards.at(0)?.nextCursor
                  : projectPage.nextCursor,
        invitationCount: invitations.length,
    };
}
