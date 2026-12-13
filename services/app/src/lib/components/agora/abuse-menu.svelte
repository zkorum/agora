<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { page } from "$app/state";
  import { participantOpinionHref } from "$logic/agora/participant-paths.js";
  import ParticipantOpinionMenu from "$ui/agora/participant-opinion-menu.svelte";
  import type { ParticipantOpinionMenuItem } from "$ui/agora/view-types.js";

  import { reportLabels, type Target } from "./abuse-report.js";
  import AbuseReportDialog from "./abuse-report-dialog.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  let {
    target,
    username,
    displayedText,
    publicSlug,
    ondelete,
  }: {
    target: Target;
    username?: string;
    displayedText?: string;
    publicSlug?: string;
    ondelete?: (trigger: HTMLElement) => void;
  } = $props();
  const session = getProjectManagementSession();
  let selection = $state.raw<{
    target: Target;
    opener: HTMLElement;
    owner?: string;
    displayedText?: string;
  }>();
  const items = $derived.by(() => {
    const actions: ParticipantOpinionMenuItem[] = [
      {
        kind: "report",
        label: reportLabels[target.kind](),
        open(opener) {
          selection = { target, opener, owner: session.userId, displayedText };
        },
      },
    ];
    const origin = target;
    if (origin.kind === "prioritizationItem" && ondelete)
      actions.push({ kind: "delete", open: ondelete });
    if (origin.kind === "opinion") {
      const href = participantOpinionHref({
        conversationSlugId: origin.conversationSlugId,
        opinionSlugId: origin.opinionSlugId,
        publicSlug,
      });
      actions.unshift({
        kind: "copy",
        link: new URL(href, page.url.origin).href,
      });
    }
    const name = username;
    if (
      name &&
      name !== session.username &&
      (origin.kind === "opinion" || origin.kind === "gatheringResponse")
    ) {
      actions.push({
        kind: "reportAccount",
        open(opener) {
          selection = {
            target: { kind: "user", origin, username: name },
            opener,
            owner: session.userId,
            displayedText,
          };
        },
      });
    }
    return actions;
  });
</script>

<ParticipantOpinionMenu {items} label={m.abuse_actions()} />
{#if selection && selection.owner === session.userId}
  <AbuseReportDialog
    {...selection}
    onclose={() => {
      selection = undefined;
    }}
  />
{/if}
