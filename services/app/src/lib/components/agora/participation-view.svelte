<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import BwsChoice from "$ui/agora/bws-choice.svelte";
  import ChoiceGroup from "$ui/agora/choice-group.svelte";
  import ContentCard from "$ui/agora/content-card.svelte";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import GatheringAnswerList from "$ui/agora/gathering-answer-list.svelte";
  import OpinionCard from "$ui/agora/opinion-card.svelte";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";
  import type {
    BwsSelection,
    OpinionVoteChoice,
  } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import ExpandableText from "$ui/shared/expandable-text.svelte";
  import Field from "$ui/shared/field.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import Panel from "$ui/shared/panel.svelte";

  import QvAllocationEditor from "./qv-allocation-editor.svelte";
  import type {
    ParticipationResponse,
    ParticipationViewData,
  } from "./view-types.js";

  let {
    data,
    dir,
  }: {
    data: ParticipationViewData;
    dir: "ltr" | "rtl";
  } = $props();
  const { author, title, description, status } = $derived(data);
  let selections = $state<Record<string, OpinionVoteChoice | undefined>>({});
  let choice = $state<string | undefined>();
  let bwsSelection = $state<BwsSelection>();
  let dialog = $state(false);
  let reading = $state<ParticipationResponse | { content: string }>();
</script>

<div
  class="
    mx-auto px-10 pb-16
    max-md:px-5 max-md:pt-6 max-md:pb-0
    max-md:[--participation-footer-gutter:--spacing(5)]
  "
>
  <div
    class="
      mb-12 flex min-h-[71px] flex-wrap items-center gap-3 border-b
      border-sky-lighter text-xs text-ink-light
      max-md:hidden
    "
  >
    <Icon name="back" size={16} />{data.projectTitle}<span aria-hidden="true"
      >/</span
    >{title}
  </div>
  <header
    class="
      mb-12 flex flex-col gap-2
      max-md:mb-4 max-md:gap-4
    "
  >
    <div class="flex min-h-[30px] flex-wrap items-center justify-between gap-4">
      {#if data.kind === "comparisons" || data.kind === "qv"}
        <ConversationBadge
          kind="prioritizing"
          method={data.kind === "qv" ? "qv" : data.comparisonMethod}
        />
      {:else}
        <ConversationBadge kind={data.kind} />
      {/if}
      <ConversationBadge {status} />
    </div>
    <h1
      class="
        text-title-sm font-bold
        md:text-title-md
      "
    >
      {title}
    </h1>
    <div class="text-base text-ink-light">
      <ExpandableText text={description} />
    </div>
  </header>
  {#if data.kind === "polis" || data.kind === "qv"}
    <div
      class="
        mb-4 flex min-h-14 items-center gap-3
        max-md:gap-2 max-md:border-b max-md:border-sky-lighter
      "
    >
      <div
        class="
          flex flex-1 items-stretch self-stretch border-b border-sky-lighter
          text-base
          max-md:border-0
        "
        aria-label="Activity sections"
      >
        <span
          class="
            flex items-center gap-2 border-b-2 border-primary-base px-3 py-2
            whitespace-nowrap
          "
          >Statements <span
            class="rounded-[3px] bg-sky-lighter px-1 text-xs text-ink-light"
            >{formatAmount(
              data.kind === "polis"
                ? data.opinions.length
                : data.allocations.length,
            )}</span
          ></span
        >
        <Button
          variant="unstyled"
          class="
            flex items-center gap-2 border-0 bg-transparent px-3 py-2
            whitespace-nowrap text-sky-dark
          "
          type="button"
          disabled>Analysis <Icon name="analysis" size={20} /></Button
        >
      </div>
      <Button
        variant="unstyled"
        class="
          flex h-[42px] items-center gap-3 rounded-lg border border-sky-lighter
          bg-sky-white px-3 py-2 text-sm text-ink-light
          max-md:size-9 max-md:border-0 max-md:bg-sky-lighter max-md:p-2.5
          max-md:text-sky-dark
        "
        type="button"
        disabled
        aria-label="Sort by: Recent"
        ><span class="icon-[lucide--arrow-down-up]" aria-hidden="true"
        ></span><span
          class="
            flex items-center gap-5
            max-md:hidden
          ">Recent <Icon name="chevron" size={16} /></span
        ></Button
      >
      {#if data.kind === "polis"}<span class="max-md:hidden"
          ><Button
            variant="solid"
            size="control"
            disabled={status === "closed"}
            onclick={() => (dialog = true)}
            ><Icon name="plus" size={16} />Add statement</Button
          ></span
        >{/if}
    </div>
  {:else if data.kind === "gathering"}
    <div class="mb-6 flex flex-wrap items-center justify-between gap-4">
      <Button
        variant="solid"
        size="control"
        disabled={status === "closed"}
        onclick={() => (dialog = true)}
        ><Icon name="plus" size={16} />Add response</Button
      >
    </div>
  {/if}
  {#if data.kind === "polis"}
    <div
      class="
        flex flex-col gap-6
        max-md:gap-4
      "
    >
      {#each data.opinions as { id, text, identity } (id)}<OpinionCard
          {text}
          {identity}
          selected={selections[id]}
          onvote={(value: OpinionVoteChoice) => {
            selections[id] = value;
          }}
          disabled={status === "closed"}
        />{/each}
    </div>
  {:else if data.kind === "qv"}
    <QvAllocationEditor
      rows={data.allocations}
      totalCredits={data.totalCredits}
      voteLimit={data.voteLimit}
      mode={{ kind: status === "closed" ? "closed" : "editing" }}
      onread={(id: string) => {
        reading = data.allocations.find((row) => row.id === id);
      }}
    />
  {:else if data.kind === "comparisons"}
    <Panel
      title={data.comparisonMethod === "pairwise"
        ? "Choose the statement you would prioritise"
        : "Choose the most and least important statement"}
    >
      {#if data.comparisonMethod === "pairwise"}<ChoiceGroup
          label="Prioritise a statement"
          items={data.items.map(({ id, content }) => ({
            value: id,
            content,
            label: "Choose this statement",
          }))}
          selected={choice}
          onselect={(next: string | undefined) => {
            choice = next;
          }}
          disabled={status === "closed"}
        />
      {:else}<BwsChoice
          items={data.items.map(({ id, content }) => ({ value: id, content }))}
          selection={bwsSelection}
          onchange={(next: BwsSelection) => (bwsSelection = next)}
          disabled={status === "closed"}
        />{/if}
    </Panel>
  {:else}
    <div
      class="
        flex flex-col gap-6
        max-md:gap-4
      "
    >
      {#each data.responses as response, index (response.id)}<ContentCard
          {author}
          fields={response.fields}
          position={{ current: index + 1, total: data.responses.length }}
          onread={() => {
            reading = response;
          }}
        />{/each}
    </div>
  {/if}
  {#if data.kind === "polis"}
    <div
      class="
        sticky bottom-0 z-1 mx-[-21px] mt-6 hidden border-t border-sky-lighter
        bg-sky-white px-5 pt-3 pb-10
        max-md:block
      "
    >
      <Button
        class="
          max-md:min-h-[50px] max-md:w-full max-md:rounded-full max-md:text-base
          max-md:font-normal
        "
        variant="solid"
        size="control"
        disabled={status === "closed"}
        onclick={() => (dialog = true)}
        ><Icon name="plus" size={16} />Add statement</Button
      >
    </div>
  {/if}
</div>

<Dialog
  bind:open={dialog}
  {dir}
  title={data.kind === "gathering" ? "Add a response" : "Add a statement"}
  description="Submission is not available yet."
>
  <div
    class="
      flex flex-col gap-6
      max-md:gap-4
    "
  >
    {#if data.kind === "gathering"}<Field
        label="Title"
        placeholder="Give your response a title"
      />{/if}<Field
      label={data.kind === "gathering" ? "Your response" : "Your statement"}
      multiline
      placeholder="Share your perspective…"
    />
  </div>
  {#snippet footer()}<Button
      variant="neutral"
      size="control"
      onclick={() => (dialog = false)}>Cancel</Button
    ><Button variant="solid" size="control" disabled>Submit</Button>{/snippet}
</Dialog>
<Dialog
  bind:open={
    () => reading !== undefined,
    (next: boolean) => {
      if (!next) reading = undefined;
    }
  }
  {dir}
  variant={reading && "fields" in reading ? "reader" : undefined}
  title={reading && "fields" in reading
    ? m.gathering_analysis_read()
    : "Statement"}
  description="Full response"
>
  <div
    class="
      flex flex-col gap-6
      max-md:gap-4
    "
  >
    {#if reading && "content" in reading}
      <PrioritizationItemContent content={reading.content} />
    {:else if reading}
      <GatheringAnswerList fields={reading.fields} />
    {/if}
  </div>
</Dialog>
