<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  let {
    view,
    header = false,
  }: {
    view:
      "statements" | "single" | "analysis" | "ballot" | "responses" | "form";
    header?: boolean;
  } = $props();
</script>

<div class="grid min-w-0 content-start gap-3">
  {#if header || view !== "analysis"}
    <span role="status" class="sr-only"
      >{m.participant_conversation_loading()}</span
    >
  {/if}
  {#if header}
    <div class="@container grid gap-4 pb-3">
      <Skeleton class="aspect-project-banner h-auto w-full rounded-md" />
      <div class="flex items-center justify-between gap-2">
        <Skeleton class="h-7 w-28" />
        <Skeleton class="h-10 w-36" />
      </div>
      <Skeleton
        class="
          h-7 w-3/4
          @min-[37rem]:h-9
        "
      />
      <Skeleton class="w-5/6" />
      <div class="flex gap-4 border-b border-sky-light py-3">
        <Skeleton class="h-5 w-28" />
        <Skeleton class="h-5 w-24" />
      </div>
    </div>
  {/if}
  {#if view === "analysis" && !header}
    <div class="flex justify-center py-8">
      <LoadingStatus label={m.draft_preview_analysis()} />
    </div>
  {:else if view === "analysis"}
    <Skeleton class="h-5 w-2/5" />
    <div
      class="
        grid gap-4 rounded-xl border border-sky-lighter bg-sky-white p-4
        sm:p-6
      "
    >
      <Skeleton class="h-6 w-1/3" />
      <Skeleton
        class="
          h-48 w-full
          sm:h-60
        "
      />
      <Skeleton class="w-4/5" />
    </div>
    {#each ["w-4/5", "w-2/3", "w-3/4", "w-1/2"] as width (width)}
      <div
        class="
          grid gap-3 rounded-xl border border-sky-lighter bg-sky-white p-4
        "
      >
        <Skeleton class={width} />
        <Skeleton class="w-full rounded-full" />
        <Skeleton class="w-1/3" />
      </div>
    {/each}
  {:else if view === "ballot" || view === "form"}
    <div
      class="
        grid gap-5 rounded-xl border border-sky-lighter bg-sky-white p-4
        sm:p-6
      "
    >
      <Skeleton class="h-5 w-3/5" />
      <Skeleton class="w-4/5" />
      {#each ["h-5 w-2/3", "h-5 w-1/2", "h-5 w-3/5", "h-5 w-2/5", "h-5 w-1/3"] as line (line)}
        <div
          class="
            flex items-center justify-between gap-4 border-t border-sky-lighter
            py-4
          "
        >
          <Skeleton class={line} />
          <Skeleton class="h-10 w-1/4" />
        </div>
      {/each}
    </div>
  {:else}
    {#each view === "single" ? ["h-5 w-3/4"] : ["h-5 w-2/3", "h-5 w-4/5", "h-5 w-1/2", "h-5 w-3/4", "h-5 w-3/5", "h-5 w-5/6"] as line (line)}
      <div
        class="
          grid gap-3 rounded-xl border border-sky-lighter bg-sky-white p-4
          sm:px-6 sm:pt-6
        "
      >
        <div class="flex items-center gap-3">
          <Skeleton class="size-9 rounded-xl" />
          <Skeleton class="w-28 max-w-1/2" />
        </div>
        <Skeleton class={line} />
        {#if view === "responses"}
          <Skeleton class="w-1/3" />
        {:else}
          <div
            class="
              grid w-full max-w-104 grid-cols-3 gap-2
              max-sm:mx-auto
              sm:gap-4
            "
          >
            {#each ["disagree", "pass", "agree"] as choice (choice)}
              <Skeleton
                class="
                  h-11
                  sm:h-12.5
                "
              />
            {/each}
          </div>
        {/if}
      </div>
    {/each}
  {/if}
</div>
