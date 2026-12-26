<script lang="ts">
  import Text from "$ui/shared/text.svelte";

  import LandingAction from "./landing-action.svelte";

  interface Action {
    label: string;
    href: string;
    download?: string;
  }

  let {
    heading,
    description,
    primary,
    secondary,
    highlighted = false,
  }: {
    heading: string;
    description: string;
    primary: Action;
    secondary: Action;
    highlighted?: boolean;
  } = $props();
</script>

<section
  class={[
    `
      mt-14 flex flex-wrap items-center gap-5
      sm:mt-[72px]
    `,
    highlighted
      ? `
        rounded-3xl bg-primary-lightest p-6
        sm:px-12 sm:py-9
      `
      : "border-t border-border pt-8 pb-4",
  ]}
>
  <div class="min-w-0 flex-[1_1_25rem]">
    <Text
      element="h2"
      size="title-sm"
      weight="bold"
      class="mb-1 text-ink-darkest">{heading}</Text
    >
    <Text size="base" class="text-secondary-foreground">{description}</Text>
  </div>
  <div
    class="
      flex max-w-full flex-wrap gap-3
      max-sm:w-full
    "
  >
    <LandingAction {...primary} />
    <LandingAction {...secondary} variant="secondary" />
  </div>
</section>
