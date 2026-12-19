<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    title,
    description,
    actions,
    labelledby,
    appearance,
    children,
  }: {
    title?: string;
    description?: string;
    actions?: Snippet;
    appearance?: "activity" | "activity-summary" | "project";
    labelledby?: string;
    children: Snippet;
  } = $props();
  const compactHeadingAction = $derived(
    appearance === "activity" && Boolean(title) && actions !== undefined,
  );
</script>

<section
  class={[
    "min-w-0 border border-sky-lighter",
    appearance === "project"
      ? `
        rounded-2xl
        md:p-[clamp(16px,3vw,40px)]
      `
      : appearance
        ? `
          rounded-2xl
          md:p-10
        `
        : `
          rounded-(--panel-radius,12px)
          md:p-(--panel-padding,28px)
        `,
    appearance === "activity"
      ? `
        bg-sky-off-white
        max-md:px-3 max-md:py-3.5
      `
      : `
        bg-(--panel-background,var(--sky-white))
        max-md:px-4 max-md:py-5
      `,
  ]}
  aria-labelledby={labelledby}
>
  {#if Boolean(title) || Boolean(description) || Boolean(actions)}
    <header
      class={[
        `
          flex flex-wrap items-center justify-between gap-3
          md:mb-6 md:gap-4
        `,
        appearance === "activity" ? "mb-3" : "mb-4",
        compactHeadingAction &&
          `
            max-md:grid max-md:grid-cols-[minmax(0,1fr)_fit-content(48%)]
            max-md:gap-x-2 max-md:gap-y-1
          `,
      ]}
    >
      <div class={compactHeadingAction ? "max-md:contents" : undefined}>
        {#if title}<h2
            class={[
              "text-panel-title font-semibold wrap-anywhere",
              compactHeadingAction && "max-md:hyphens-auto",
            ]}
          >
            {title}
          </h2>{/if}{#if description}<p
            class={[
              "mt-1.5 text-sm text-ink-light",
              compactHeadingAction &&
                "max-md:col-span-full max-md:row-start-2 max-md:mt-0",
            ]}
          >
            {description}
          </p>{/if}
      </div>
      {#if actions}{@render actions()}{/if}
    </header>
  {/if}
  {@render children()}
</section>
