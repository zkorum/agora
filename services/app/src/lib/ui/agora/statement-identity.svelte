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
    edited = false,
    compactBallot = false,
  }: {
    identity: StatementIdentity;
    edited?: boolean;
    compactBallot?: boolean;
  } = $props();
</script>

{#if identity.kind === "submitted"}
  <ContentAuthorByline
    author={submittedStatementAuthor(identity)}
    {compactBallot}
  />
{:else if identity.credit}
  <ContentAuthorByline
    author={{
      ...identity.credit,
      detail: identity.kind === "seed" ? m.participant_seed_item() : undefined,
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
    <span class="inline-flex min-w-0 items-center gap-1.5">
      <span class="truncate font-medium">{m.participant_seed_item()}</span>
    </span>
  </span>
{:else if identity.kind === "configured"}
  <span class="text-sm font-medium text-ink-light"
    >{m.authoring_statement()}</span
  >
{/if}
{#if identity.kind === "linked"}<LinkedStatementOrigin />{/if}
{#if edited}<span class="text-xs text-ink-light"
    >{m.polis_analysis_edited()}</span
  >{/if}
