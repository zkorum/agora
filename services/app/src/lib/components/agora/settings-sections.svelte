<script lang="ts" generics="Section extends string">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import Select from "$ui/shared/select.svelte";

  import type { createSettingsSectionScroller } from "./settings-section-scroller.js";

  let {
    id,
    label,
    dir,
    sections,
    active,
    scroller,
    variant,
    disabled,
    children,
  }: {
    id: string;
    label: string;
    dir: "ltr" | "rtl";
    sections: readonly { id: Section; label: string }[];
    active: Section;
    scroller: ReturnType<typeof createSettingsSectionScroller<Section>>;
    children: Snippet;
  } & (
    | { variant: "create" | "project"; disabled: boolean }
    | { variant: "participation"; disabled?: never }
  ) = $props();

  const items = $derived(
    sections.map(({ id, label }) => ({ value: id, label })),
  );
</script>

<div
  class={[
    `
      flex min-h-0 min-w-0 flex-1 gap-4
      max-sm:flex-col
    `,
    variant === "create" ? "items-start" : "max-sm:gap-3",
  ]}
>
  <nav
    aria-label={label}
    class="
      w-full shrink-0
      sm:max-h-full sm:w-40 sm:overflow-y-auto sm:wrap-anywhere
    "
  >
    <div
      class="
        grid grid-cols-[fit-content(40%)_minmax(0,1fr)] items-center gap-3
        sm:hidden
      "
    >
      <label
        for={`${id}-section-select`}
        class="text-sm font-medium wrap-anywhere text-ink-light"
      >
        {m.settings_section()}
      </label>
      <Select
        type="single"
        variant="field"
        {dir}
        {items}
        placeholder={label}
        value={active}
        onValueChange={(value: Section | undefined) => {
          if (value !== undefined) scroller.reveal({ section: value });
        }}
        triggerClass="py-2"
        triggerProps={{ id: `${id}-section-select` }}
      />
    </div>
    <div
      class="
        hidden
        sm:flex sm:flex-col
      "
    >
      {#each sections as section (section.id)}
        <Button
          variant="unstyled"
          class="
            rounded-xl px-4 py-3 text-start text-sm leading-[21px] font-medium
            text-ink-light
            hover:bg-sky-lighter hover:text-ink-dark
            focus-visible:outline-2 focus-visible:-outline-offset-2
            focus-visible:outline-primary-base
            aria-[current=location]:bg-sky-lighter
            aria-[current=location]:text-ink-dark
          "
          aria-controls={`${id}-${section.id}`}
          aria-current={active === section.id ? "location" : undefined}
          onclick={() => {
            scroller.reveal({ section: section.id });
          }}
        >
          {section.label}
        </Button>
      {/each}
    </div>
  </nav>
  <svelte:element
    this={variant === "participation" ? "div" : "fieldset"}
    {disabled}
    {@attach scroller.attach}
    class={[
      `
        relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto
        overscroll-contain
      `,
      variant === "create"
        ? `
          max-h-full scroll-pt-3 gap-7 rounded-2xl border border-sky-lighter
          bg-sky-white p-7
          max-sm:w-full max-sm:px-4 max-sm:py-5
        `
        : `
          pb-3
          sm:scroll-pt-7 sm:gap-7 sm:rounded-2xl sm:border sm:border-sky-lighter
          sm:bg-sky-white sm:p-7
        `,
      variant === "project" &&
        `
          scroll-pt-0 gap-4
          *:focus-visible:outline-2 *:focus-visible:-outline-offset-2
          *:focus-visible:outline-primary-base
        `,
      variant === "participation" &&
        `
          gap-5
          [&>section]:grid [&>section]:shrink-0 [&>section]:gap-4
          [&>section]:focus-visible:outline-primary-base
        `,
    ]}
  >
    {@render children()}
  </svelte:element>
</div>
