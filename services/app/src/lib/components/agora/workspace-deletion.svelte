<script lang="ts">
  import { tick, untrack } from "svelte";

  import type { WorkspaceDeletionTarget } from "#lib/api/agora/projects.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, localizeHref } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { navigating, page } from "$app/state";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import SettingsDangerZone from "$ui/agora/settings-danger-zone.svelte";
  import Button from "$ui/shared/button.svelte";
  import ConfirmationActions from "$ui/shared/confirmation-actions.svelte";
  import { showStatusToast } from "$ui/shared/toast.js";

  import EditorDialog from "./editor-dialog.svelte";
  import { createProjectOwnerPresentation } from "./project-owner-presentation.svelte.js";
  import type { DeletionDialogSubject } from "./view-types.js";

  let {
    target,
    dir,
    sectionId,
    opener,
    disabled = false,
    open = $bindable(false),
    ondeleted,
  }: {
    target: DeletionDialogSubject;
    dir: "ltr" | "rtl";
    disabled?: boolean;
  } & (
    | { sectionId: string; opener?: never; open?: never; ondeleted?: never }
    | {
        sectionId?: never;
        opener: HTMLButtonElement | null;
        open: boolean;
        ondeleted: () => void;
      }
  ) = $props();
  const { projects } = getWorkspaceProjects();
  const presentOwner = createProjectOwnerPresentation();
  const cancelId = $props.id();
  let sectionButton = $state.raw<HTMLButtonElement | HTMLAnchorElement | null>(
    null,
  );
  let pending = $state(false);
  let failed = $state(false);
  // Keep the warning and write preconditions tied to the same opening, even
  // if the project owners or activity status change while the dialog is open.
  const review = $derived(
    open
      ? untrack(() =>
          target.kind === "project"
            ? {
                ...target,
                activityCounts: projects.getActivityStatusCounts(
                  target.project.projectSlug,
                ),
              }
            : target,
        )
      : undefined,
  );
  const subject = $derived(review ?? target);
  const action = $derived(
    subject.kind === "project"
      ? m.project_delete_action()
      : m.conversation_delete_action(),
  );
  const activityWarnings = {
    open: {
      describe: m.conversation_delete_open,
      confirm: m.conversation_delete_confirm_open,
    },
    closed: {
      describe: m.conversation_delete_closed,
      confirm: m.conversation_delete_confirm_closed,
    },
    draft: {
      describe: m.conversation_delete_draft,
      confirm: m.conversation_delete_confirm_draft,
    },
  };
  const activityWarning = $derived(
    subject.kind === "conversation"
      ? activityWarnings[subject.conversation.status]
      : undefined,
  );
  const title = $derived(
    subject.kind === "project"
      ? m.project_delete_title({ title: subject.project.projectTitle })
      : m.conversation_delete_title({
          title:
            subject.conversation.title.trim() ||
            m.project_workspace_activity_untitled(),
        }),
  );
  const description = $derived(
    activityWarning?.describe() ?? m.project_delete_description(),
  );
  const sharedOwners = $derived(
    review?.kind === "project" && review.project.ownerOrganizations.length > 1
      ? new Intl.ListFormat(getLocale()).format(
          review.project.ownerOrganizations.map(
            (owner) => presentOwner(owner).organization.name,
          ),
        )
      : undefined,
  );

  function setOpen(next: boolean) {
    if (pending || (next && disabled)) return;
    failed = false;
    open = next;
  }
  async function confirm() {
    if (!review || disabled || pending) return;
    const origin = page.url.href;
    const command: WorkspaceDeletionTarget =
      review.kind === "project"
        ? {
            kind: review.kind,
            projectSlug: review.project.projectSlug,
            expectedOwnerOrganizationSlugs:
              review.project.ownerOrganizationSlugs,
            expectedActivityCounts: review.activityCounts,
          }
        : {
            kind: review.kind,
            projectSlug: review.projectSlug,
            conversationId: review.conversation.id,
            expectedStatus: review.conversation.status,
          };
    const afterDelete = ondeleted;
    pending = true;
    failed = false;
    try {
      if (!(await projects.deleteWorkspaceItem(command))) {
        failed = true;
        return;
      }
      open = false;
      // Allow the removed editor and its unsaved-change guard to unmount.
      await tick();
      if (page.url.href !== origin || navigating.type !== null) return;
      if (afterDelete) {
        afterDelete();
        return;
      }
      await goto(
        localizeHref(
          command.kind === "project"
            ? resolve("/(agora)/projects")
            : resolve("/(agora)/project/[projectSlug]", {
                projectSlug: command.projectSlug,
              }),
        ),
        { replace: true },
      );
    } catch {
      if (open) failed = true;
      else
        showStatusToast({
          id: "workspace-deletion-navigation",
          message: m.authoring_action_failed(),
        });
    } finally {
      pending = false;
    }
  }
</script>

{#if sectionId}
  <SettingsDangerZone id={sectionId}>
    <p class="text-sm text-ink-light">{description}</p>
    <Button
      variant="danger"
      size="control"
      class="max-w-full wrap-anywhere whitespace-normal"
      aria-haspopup="dialog"
      bind:ref={sectionButton}
      disabled={disabled || pending}
      onclick={() => {
        setOpen(true);
      }}>{action}</Button
    >
  </SettingsDangerZone>
{/if}
<EditorDialog
  {dir}
  bind:open={() => open, setOpen}
  dirty={false}
  busy={pending}
  headingRole="confirmation"
  {title}
  {description}
  closeLabel={m.workspace_dialog_close()}
  contentProps={{
    "aria-busy": pending,
    escapeKeydownBehavior: pending ? "ignore" : "close",
    interactOutsideBehavior: pending ? "ignore" : "close",
    onOpenAutoFocus(event: Event) {
      const cancel = document.getElementById(cancelId);
      if (cancel) {
        event.preventDefault();
        cancel.focus({ preventScroll: true });
      }
    },
    onCloseAutoFocus(event: Event) {
      const button = sectionButton ?? opener;
      if (button?.isConnected) {
        event.preventDefault();
        button.focus({ preventScroll: true });
      }
    },
  }}
>
  {#if review?.kind === "project"}
    <p
      >{m.project_delete_activity_status({
        open: formatExactAmount(review.activityCounts.open),
        closed: formatExactAmount(review.activityCounts.closed),
        drafts: formatExactAmount(review.activityCounts.drafts),
      })}</p
    >
  {/if}
  {#if sharedOwners}<p
      >{m.project_delete_shared_owners({ owners: sharedOwners })}</p
    >{/if}
  {#if failed}<p role="alert" class="text-red-darkest"
      >{m.authoring_action_failed()}</p
    >{/if}
  {#snippet footer(requestCancel)}
    <div class="flex w-full flex-wrap justify-end gap-2">
      <ConfirmationActions
        {cancelId}
        cancelLabel={m.project_create_cancel()}
        cancelDisabled={pending}
        confirmLabel={activityWarning?.confirm() ?? action}
        confirmDisabled={pending || disabled}
        oncancel={requestCancel}
        onconfirm={() => void confirm()}
      />
    </div>
  {/snippet}
</EditorDialog>
