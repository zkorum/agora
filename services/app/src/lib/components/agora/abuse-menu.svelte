<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { page } from "$app/state";
  import { participantOpinionHref } from "$logic/agora/participant-paths.js";
  import ParticipantOpinionMenu from "$ui/agora/participant-opinion-menu.svelte";
  import type { ParticipantOpinionMenuItem } from "$ui/agora/view-types.js";

  import {
    reportLabels,
    type ReportSelection,
    type Target,
  } from "./abuse-report.js";
  import AbuseReportDialog from "./abuse-report-dialog.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  let {
    target,
    displayedText,
    publicSlug,
    viewOriginal = false,
    onreport,
    edit,
    ondelete,
  }: {
    displayedText?: string;
    publicSlug?: string;
    onreport?: (selection: ReportSelection) => void;
  } & (
    | {
        target: Extract<Target, { kind: "opinion" }>;
        viewOriginal: true;
        edit?: never;
        ondelete?: never;
      }
    | {
        target: Target;
        viewOriginal?: false;
        edit?: { disabled: boolean; open: (trigger: HTMLElement) => void };
        ondelete?: (trigger: HTMLElement) => void;
      }
  ) = $props();
  const session = getProjectManagementSession();
  let selection = $state.raw<ReportSelection>();
  const items = $derived.by(() => {
    const actions: ParticipantOpinionMenuItem[] = [];
    if (target.kind === "opinion") {
      const href = participantOpinionHref({
        conversationSlugId: target.conversationSlugId,
        opinionSlugId: target.opinionSlugId,
        publicSlug,
      });
      if (viewOriginal) actions.push({ kind: "viewOriginal", href });
      else if (edit) actions.push({ kind: "edit", ...edit });
      actions.push({
        kind: "copy",
        link: new URL(href, page.url.origin).href,
      });
    }
    actions.push({
      kind: "report",
      label: reportLabels[target.kind](),
      open(opener) {
        const report = { target, opener, owner: session.userId, displayedText };
        if (onreport) onreport(report);
        else selection = report;
      },
    });
    if (
      ondelete &&
      (target.kind === "opinion" || target.kind === "prioritizationItem")
    )
      actions.push({ kind: "delete", open: ondelete });
    return actions;
  });
</script>

<ParticipantOpinionMenu {items} label={m.abuse_actions()} />
{#if selection}
  <AbuseReportDialog
    {...selection}
    onclose={() => {
      selection = undefined;
    }}
  />
{/if}
