<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import {
    type StatementIdentity,
    submittedStatementAuthor,
  } from "$logic/agora/statement-identity.js";

  import ContentAuthorByline from "./content-author.svelte";
  import ContentAvatar from "./content-avatar.svelte";
  import LinkedStatementOrigin from "./linked-statement-origin.svelte";

  let {
    identity,
    search,
    edited = false,
    compactBallot = false,
  }: {
    identity: StatementIdentity;
    search?: string;
    edited?: boolean;
    compactBallot?: boolean;
  } = $props();
</script>

{#if identity.kind === "submitted"}
  <ContentAuthorByline
    author={submittedStatementAuthor(identity)}
    {search}
    {compactBallot}
  />
{:else if identity.kind === "deleted-account"}
  <ContentAuthorByline
    author={{
      name: m.statement_deleted_account(),
      timestamp: identity.createdAt,
    }}
    deletedAccount
    {compactBallot}
  />
{:else if identity.kind !== "redacted" && identity.credit}
  <ContentAuthorByline
    author={{
      ...identity.credit,
      timestamp: identity.createdAt ?? identity.credit.timestamp,
      detail: identity.kind === "seed" ? m.participant_seed_item() : undefined,
    }}
    {compactBallot}
  />
{:else if identity.kind !== "redacted" && identity.createdAt !== undefined}
  <ContentAuthorByline
    author={{
      name:
        identity.kind === "seed"
          ? m.participant_seed_item()
          : identity.kind === "linked"
            ? m.linked_statement_origin()
            : m.authoring_statement(),
      timestamp: identity.createdAt,
    }}
    {compactBallot}
  />
{:else if identity.kind === "seed"}
  <span
    class={[
      "inline-flex min-w-0 items-center gap-4 text-sm text-ink-light",
      compactBallot && "compact-ballot:gap-2 compact-ballot:text-xs",
    ]}
  >
    <ContentAvatar seed="seed" {compactBallot} />
    <span class="min-w-0 font-medium wrap-anywhere"
      >{m.participant_seed_item()}</span
    >
  </span>
{:else if identity.kind === "configured"}
  <span class="text-sm font-medium text-ink-light"
    >{m.authoring_statement()}</span
  >
{/if}
{#if identity.kind === "linked" && (identity.credit !== undefined || identity.createdAt === undefined)}
  <LinkedStatementOrigin />
{/if}
{#if edited && identity.kind !== "redacted"}
  <span class="text-xs text-ink-light">{m.polis_analysis_edited()}</span>
{/if}
