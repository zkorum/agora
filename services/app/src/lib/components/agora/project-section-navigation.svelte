<script lang="ts" generics="Section extends string">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import Select from "$ui/shared/select.svelte";

  let {
    id,
    label,
    dir,
    sections,
    active,
    onSelect,
  }: {
    id: string;
    label: string;
    dir: "ltr" | "rtl";
    sections: readonly { id: Section; label: string }[];
    active: Section;
    onSelect: (section: Section) => void;
  } = $props();

  const items = $derived(
    sections.map(({ id, label }) => ({ value: id, label })),
  );
</script>

<nav
  aria-label={label}
  class="
    w-full shrink-0
    sm:w-40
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
        if (value !== undefined) onSelect(value);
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
          onSelect(section.id);
        }}
      >
        {section.label}
      </Button>
    {/each}
  </div>
</nav>
