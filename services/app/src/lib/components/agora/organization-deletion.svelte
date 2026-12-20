<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onMount, type Snippet, untrack } from "svelte";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import {
    confirmOrganizationDeletion,
    organizationDeletionKey,
    organizationDeletionOutcomeOptions,
    type OrganizationDeletionReview,
    organizationDeletionReviewOptions,
    pendingOrganizationDeletion,
    refreshAfterOrganizationDeletion,
  } from "#lib/api/organization-deletion.js";
  import { denyOrganizationProfileAccess } from "#lib/api/organization-management-cache.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { navigating, page } from "$app/state";
  import Button from "$ui/shared/button.svelte";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import EditorDialog from "./editor-dialog.svelte";
  import { organizationsHref } from "./organization-links.js";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    allowed,
    organizationSlugId,
    unavailable,
    userId,
  }: {
    allowed: boolean;
    organizationSlugId: string;
    unavailable: Snippet;
    userId: string;
  } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const origin = untrack(() => page.url.pathname);
  const pending = untrack(() =>
    pendingOrganizationDeletion({ userId, organizationSlugId }),
  );
  const queryFilter = untrack(() => ({
    queryKey: [organizationDeletionKey, userId, organizationSlugId],
  }));
  let open = $state(false);
  let review = $state.raw<OrganizationDeletionReview>();
  let pendingProof = $state<string>();
  let status = $state<
    | "reading"
    | "ready"
    | "saving"
    | "checking"
    | "unconfirmed"
    | "expired"
    | "failed"
    | "denied"
  >("reading");
  let changed = $state(false);
  let opener = $state<HTMLButtonElement | null>(null);
  let cancelButton = $state<HTMLButtonElement | null>(null);
  let mounted = false;
  let visit = 0;
  const busy = $derived(status === "saving" || status === "checking");

  function current(generation: number) {
    return (
      mounted &&
      visit === generation &&
      session.userId === userId &&
      page.url.pathname === origin
    );
  }

  onMount(() => {
    mounted = true;
    pendingProof = pending.read();
    if (pendingProof) {
      open = true;
      void checkOutcome();
    }
    return () => {
      mounted = false;
      void cache.cancelQueries(queryFilter);
    };
  });

  function begin() {
    changed = false;
    open = true;
    if (pendingProof) void checkOutcome();
    else void readReview();
  }

  function dismiss() {
    ++visit;
    void cache.cancelQueries(queryFilter);
    review = undefined;
  }

  function clearPending() {
    pendingProof = undefined;
    pending.store();
  }

  function deny() {
    status = "denied";
    review = undefined;
    denyOrganizationProfileAccess({ cache, userId, organizationSlugId });
  }

  async function readReview() {
    const client = session.client;
    if (!client || !open) return;
    const generation = ++visit;
    status = "reading";
    review = undefined;
    try {
      const result = await cache.query(
        organizationDeletionReviewOptions({
          client,
          userId,
          organizationSlugId,
        }),
      );
      if (!current(generation)) return;
      if (!allowed) {
        status = "denied";
        return;
      }
      review = result;
      status = "ready";
    } catch (error) {
      if (!current(generation)) return;
      session.reportSessionError(error);
      if (hasHttpStatus(error, 403) || hasHttpStatus(error, 404)) deny();
      else status = "failed";
    }
  }

  async function deleted(generation: number) {
    clearPending();
    refreshAfterOrganizationDeletion({
      cache,
      userId,
      organizationSlugId,
    });
    if (current(generation) && navigating.type === null) {
      open = false;
      showSuccessToast({
        id: "organization-deleted",
        message: m.org_deleted(),
      });
      await goto(organizationsHref(), { replace: true });
    }
  }

  async function checkOutcome() {
    const client = session.client;
    const reviewProof = pendingProof;
    if (!client || !reviewProof || !open) return;
    const generation = ++visit;
    status = "checking";
    review = undefined;
    try {
      const result = await cache.query(
        organizationDeletionOutcomeOptions({
          client,
          userId,
          organizationSlugId,
          reviewProof,
        }),
      );
      if (!current(generation)) return;
      if (result.kind === "deleted") {
        await deleted(generation);
        return;
      }
      // The write may still be in flight. A live row is not a failed write.
      status = "unconfirmed";
    } catch (error) {
      if (!current(generation)) return;
      session.reportSessionError(error);
      if (hasHttpStatus(error, 410) || hasHttpStatus(error, 404)) {
        clearPending();
        status = "expired";
      } else status = "unconfirmed";
    }
  }

  async function confirm() {
    const client = session.client;
    if (
      !client ||
      !allowed ||
      status !== "ready" ||
      review?.kind !== "ready" ||
      !open
    )
      return;
    const generation = ++visit;
    const { reviewProof } = review;
    status = "saving";
    pendingProof = reviewProof;
    pending.store(reviewProof);
    try {
      const data = await confirmOrganizationDeletion({
        client,
        organizationSlugId,
        reviewProof,
      });
      if (!current(generation)) return;
      if (data.kind === "deleted") {
        await deleted(generation);
        return;
      }
      clearPending();
      review = data;
      status = "ready";
    } catch (error) {
      if (!current(generation)) return;
      session.reportSessionError(error);
      if (isUncertainWrite(error) || hasHttpStatus(error, 401)) {
        await checkOutcome();
        return;
      }
      clearPending();
      if (hasHttpStatus(error, 403) || hasHttpStatus(error, 404)) deny();
      else {
        changed = true;
        await readReview();
      }
    }
  }

  function retryOpenRead() {
    if (!open || document.visibilityState !== "visible") return;
    if (status === "unconfirmed") void checkOutcome();
    else if (status === "failed" && allowed) void readReview();
  }
</script>

<svelte:window ononline={retryOpenRead} />
<svelte:document onvisibilitychange={retryOpenRead} />

{#if allowed}
  <div>
    <Button bind:ref={opener} variant="danger" onclick={begin}
      >{m.org_delete_action()}</Button
    >
  </div>
{:else if !open}
  {@render unavailable()}
{/if}

{#if open}
  <EditorDialog
    bind:open
    onLocalClose={dismiss}
    dirty={false}
    {busy}
    dir={getTextDirection()}
    headingRole="confirmation"
    title={allowed && review?.kind === "ready"
      ? m.org_delete_title({ name: review.name })
      : m.org_delete_action()}
    closeLabel={m.workspace_dialog_close()}
    contentProps={{
      onOpenAutoFocus(event: Event) {
        if (cancelButton && !cancelButton.disabled) {
          event.preventDefault();
          cancelButton.focus({ preventScroll: true });
        }
      },
      onCloseAutoFocus(event: Event) {
        if (opener?.isConnected) {
          event.preventDefault();
          opener.focus({ preventScroll: true });
        }
      },
      escapeKeydownBehavior: busy ? "ignore" : "close",
      interactOutsideBehavior: busy ? "ignore" : "close",
    }}
  >
    <div role="status">
      {#if status === "reading" || status === "checking"}
        <p>{m.selector_loading()}</p>
      {:else if status === "unconfirmed"}
        <p>{m.workspace_delete_unconfirmed()}</p>
      {:else if status === "expired" || status === "denied" || !allowed}
        <p>{m.workspace_delete_unavailable()}</p>
      {:else if status === "failed"}
        <p>{m.org_delete_review_failed()}</p>
      {:else if review?.kind === "blocked"}
        <p>{m.org_delete_blocked()}</p>
      {:else if review?.kind === "ready"}
        {#if changed}<p>{m.workspace_delete_review_again()}</p>{/if}
        <p>{m.org_delete_description()}</p>
      {/if}
    </div>
    {#snippet footer(cancel)}
      <Button
        bind:ref={cancelButton}
        variant="neutral"
        disabled={busy}
        onclick={cancel}
      >
        {m.project_create_cancel()}
      </Button>
      {#if status === "unconfirmed"}
        <Button variant="neutral" onclick={() => void checkOutcome()}
          >{m.project_create_check_again()}</Button
        >
      {:else if status === "failed" && allowed}
        <Button variant="neutral" onclick={() => void readReview()}
          >{m.auth_retry()}</Button
        >
      {:else if review?.kind === "ready" && allowed}
        <Button
          variant="danger"
          loading={status === "saving"}
          disabled={status !== "ready"}
          onclick={confirm}
        >
          {m.org_delete_action()}
        </Button>
      {/if}
    {/snippet}
  </EditorDialog>
{/if}
