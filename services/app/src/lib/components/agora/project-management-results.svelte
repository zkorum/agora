<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import EmptyState from "$ui/shared/empty-state.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import Tabs from "$ui/shared/tabs.svelte";

  import type { projectManagementResults } from "./project-management-list.js";

  type Rows = ReturnType<typeof projectManagementResults>;
  let {
    rows,
    tab = $bindable(),
    pending,
    fetching,
    retry,
    onclear,
  }: {
    rows: Rows;
    tab: "all" | Rows[number]["kind"];
    pending: boolean;
    fetching: boolean;
    retry: (() => Promise<unknown>) | undefined;
    onclear: () => void;
  } = $props();

  const id = $props.id();
  const projectCount = $derived(
    rows.filter((row) => row.kind === "projects").length,
  );
  const conversationCount = $derived(rows.length - projectCount);
  const showConversationCounts = $derived(
    !pending && (!retry || conversationCount > 0),
  );
  const tabs = $derived([
    {
      value: "all",
      label: m.resources_filter_all(),
      count: showConversationCounts ? formatAmount(rows.length) : undefined,
    },
    {
      value: "projects",
      label: m.app_nav_projects(),
      count: formatAmount(projectCount),
    },
    {
      value: "conversations",
      label: m.project_create_conversations(),
      count: showConversationCounts
        ? formatAmount(conversationCount)
        : undefined,
    },
  ] as const);
  const visible = $derived(
    tab === "all" ? rows : rows.filter((row) => row.kind === tab),
  );
</script>

<Tabs
  value={tab}
  onValueChange={(value: typeof tab) => {
    tab = value;
  }}
  {tabs}
  label={m.history_search()}
  rootProps={{ dir: getTextDirection() }}
>
  {#snippet layout(list: Snippet, panels: Snippet)}
    <div class="overflow-x-auto">{@render list()}</div>
    {@render panels()}
  {/snippet}
  {#snippet panel(selected)}
    <div class="grid min-w-0 gap-4 pt-4">
      {#if visible.length}
        <ul class="divide-y divide-sky-lighter">
          {#each visible as row, index (row.href)}
            <li>
              <a
                href={row.href}
                aria-labelledby="{id}-title-{index}"
                aria-describedby="{id}-context-{index}"
                class="
                  flex items-center gap-3 rounded-lg p-3
                  hover:bg-sky-lightest
                  focus-visible:outline-2 focus-visible:outline-primary-base
                "
              >
                <span
                  aria-hidden="true"
                  class={[
                    "size-5 shrink-0 text-ink-light",
                    row.kind === "projects"
                      ? "icon-[lucide--folder]"
                      : "icon-[lucide--messages-square]",
                  ]}
                ></span>
                <span class="grid min-w-0 gap-1 wrap-anywhere">
                  <bdi id="{id}-title-{index}" class="font-medium"
                    >{row.title}</bdi
                  >
                  <span
                    id="{id}-context-{index}"
                    class="
                      flex flex-wrap items-center gap-x-2 text-sm text-ink-light
                    "
                  >
                    <span
                      >{row.kind === "projects"
                        ? m.collection_project()
                        : m.collection_activity()}</span
                    >
                    {#if row.draft}
                      <span class="rounded-sm bg-sky-lighter px-1.5"
                        >{m.project_workspace_activity_draft()}</span
                      >
                    {/if}
                    {#if row.context}
                      <span class="border-s border-sky-light ps-2">
                        <bdi>{row.context}</bdi>
                      </span>
                    {/if}
                  </span>
                </span>
              </a>
            </li>
          {/each}
        </ul>
      {/if}
      {#if selected !== "projects" && retry}
        <div class="flex flex-wrap items-center gap-3">
          <div role="status">
            <h2 class="font-medium">{m.project_create_conversations()}</h2>
            <p>{m.auth_request_error()}</p>
          </div>
          <Button variant="neutral" loading={fetching} onclick={retry}
            >{m.project_create_retry()}</Button
          >
        </div>
      {:else if selected !== "projects" && pending}
        <LoadingStatus label={m.project_document_loading()} delayMs={200} />
      {:else if !visible.length}
        <EmptyState
          title={selected === "projects"
            ? m.history_no_projects()
            : selected === "conversations"
              ? m.history_no_activities()
              : m.history_no_matches()}
          description={selected === "all" ? undefined : m.history_no_matches()}
        >
          {#snippet actions()}
            <Button variant="neutral" size="control" onclick={onclear}
              >{m.history_clear()}</Button
            >
          {/snippet}
        </EmptyState>
      {/if}
    </div>
  {/snippet}
</Tabs>
