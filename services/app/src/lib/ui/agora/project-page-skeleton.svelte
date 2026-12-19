<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Skeleton from "$ui/shared/skeleton.svelte";

  let { view }: { view: "management" | "participant" | "activities" } =
    $props();
</script>

<div role="status" class="@container grid min-w-0 grid-cols-1 gap-4">
  <span class="sr-only">
    {view === "activities"
      ? m.participant_conversation_loading()
      : m.project_create_loading()}
  </span>
  {#if view === "participant"}
    <Skeleton class="aspect-project-banner h-auto w-full rounded-md" />
  {/if}
  {#if view === "management"}
    <div class="grid min-w-0 gap-3 border-b border-sky-lighter pb-4">
      <Skeleton class="h-9 w-1/2" />
      <Skeleton class="w-2/3" />
      <Skeleton class="h-7 w-40 max-w-full" />
    </div>
    <div
      class="
        grid gap-4 rounded-2xl border border-sky-lighter bg-sky-white
        p-[clamp(16px,3vw,40px)]
      "
    >
      <Skeleton class="h-7 w-56 max-w-full" />
      <Skeleton class="w-5/6" />
      <div
        class="
          grid grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-4
        "
      >
        <Skeleton class="h-14 w-full" />
        <Skeleton class="h-14 w-full" />
      </div>
    </div>
    <div
      class="
        grid gap-4 rounded-2xl border border-sky-lighter bg-sky-off-white
        p-[clamp(16px,3vw,40px)]
      "
    >
      <div class="flex items-center justify-between gap-4">
        <Skeleton class="h-7 w-1/3" />
        <Skeleton class="h-10 w-1/4" />
      </div>
      <Skeleton class="h-28 w-full rounded-xl" />
      <Skeleton class="h-28 w-full rounded-xl" />
    </div>
  {:else if view === "participant"}
    <div
      class="
        flex flex-col-reverse gap-1
        @min-[37rem]:flex-row @min-[37rem]:items-center
      "
    >
      <Skeleton
        class="
          h-7 w-3/4
          @min-[37rem]:h-9 @min-[37rem]:w-1/2
        "
      />
      <Skeleton class="ms-auto h-10 w-36 max-w-full" />
    </div>
    <Skeleton class="w-2/3" />
    <Skeleton class="mt-2 h-7 w-40 max-w-full" />
  {/if}
  {#if view !== "management"}
    {#each ["h-6 w-2/3", "h-6 w-1/2"] as title (title)}
      <div
        class="
          grid gap-3 rounded-xl border border-sky-lighter bg-sky-white p-4
          md:p-6
        "
      >
        <div class="flex justify-between">
          <Skeleton class="h-6 w-28 max-w-1/2" />
          <Skeleton class="h-6 w-16 rounded-full" />
        </div>
        <Skeleton class={title} />
        <Skeleton class="w-5/6" />
        <div class="mt-2 border-t border-sky-lighter pt-3">
          <Skeleton class="w-24" />
        </div>
      </div>
    {/each}
  {/if}
</div>
