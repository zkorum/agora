<script lang="ts">
  import Skeleton from "./skeleton.svelte";
</script>

<div
  aria-hidden="true"
  class="flex min-w-0 flex-wrap items-center justify-between gap-3"
>
  <Skeleton
    class="
      h-10.5 w-full
      sm:w-79
    "
  />
  <div
    class="
      flex max-w-full items-center gap-2
      sm:gap-3
    "
  >
    <Skeleton
      class="
        h-10.5 w-28
        sm:w-40
      "
    />
    <Skeleton
      class="
        h-10.5 w-19
        pointer-coarse:h-13.5 pointer-coarse:w-25
      "
    />
  </div>
</div>
