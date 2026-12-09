<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import type { PreviewEmailUpdate } from "$state/agora/email-update-history.js";
  import Button from "$ui/shared/button.svelte";
  import Panel from "$ui/shared/panel.svelte";

  let {
    record,
    records,
    view,
    detailHref,
  }: {
    record: PreviewEmailUpdate | undefined;
    records: readonly PreviewEmailUpdate[];
    view: string | undefined;
    detailHref: (id: string) => string;
  } = $props();

  const date = $derived(
    new Intl.DateTimeFormat(getLocale(), {
      dateStyle: "medium",
      timeStyle: "short",
    }),
  );
</script>

{#if record}
  <Panel>
    <time class="text-sm text-ink-light" datetime={record.createdAt}
      >{date.format(new Date(record.createdAt))}</time
    >
    <p class="my-5 leading-relaxed wrap-anywhere whitespace-pre-wrap" dir="auto"
      >{record.body}</p
    >
    <h2 class="font-semibold">{m.email_update_workspace_activities()}</h2>
    <ul class="mt-2 grid list-inside list-disc gap-1 wrap-anywhere">
      {#each record.activities as item (item.id)}<li><bdi>{item.title}</bdi></li
        >{/each}
    </ul>
  </Panel>
{:else if view !== undefined}
  <Panel><p role="status">{m.email_update_workspace_missing()}</p></Panel>
{:else if records.length === 0}
  <Panel><p>{m.email_update_workspace_empty()}</p></Panel>
{:else}
  <Panel>
    <ul class="divide-y divide-sky-lighter">
      {#each records as item (item.id)}
        <li>
          <Button
            href={detailHref(item.id)}
            variant="unstyled"
            class="
              grid w-full gap-1 rounded-sm py-4 text-start
              hover:underline
              focus-visible:outline-2 focus-visible:outline-primary-base
            "
          >
            <bdi class="font-semibold wrap-anywhere text-primary-base"
              >{item.subject}</bdi
            >
            <time class="text-sm text-ink-light" datetime={item.createdAt}
              >{date.format(new Date(item.createdAt))}</time
            >
          </Button>
        </li>
      {/each}
    </ul>
  </Panel>
{/if}
