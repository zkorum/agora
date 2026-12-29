<script module lang="ts">
  import { defineMeta } from "@storybook/sveltekit";
  import type { ComponentProps } from "svelte";

  import Button from "$ui/shared/button.svelte";
  import TopBar from "$ui/shared/top-bar.svelte";

  type TopBarProps = ComponentProps<typeof TopBar>;
  type Args = Pick<TopBarProps, "hideOnScroll"> & {
    minimal?: boolean;
    dir?: "ltr" | "rtl";
  };

  const links = [
    { label: "Home", href: "/" },
    {
      label: "Use cases",
      submenu: [
        { label: "Organizations", href: "/use-cases/organizations" },
        { label: "Civic engagement", href: "/use-cases/civic-engagement" },
      ],
    },
  ] satisfies TopBarProps["links"];

  const { Story } = defineMeta({
    title: "Shared/Top bar",
    component: TopBar,
    render: template,
    parameters: { layout: "fullscreen" },
  });
</script>

{#snippet template({ minimal = false, dir = "ltr", hideOnScroll }: Args)}
  {@const navigation = minimal ? [] : links}
  <div {dir} class={hideOnScroll ? "min-h-[220vh]" : "min-h-55"}>
    <TopBar
      {hideOnScroll}
      links={navigation}
      compactLinks={navigation}
      onNavigationFocusLost={() => undefined}
    >
      {#snippet start()}<span>Agora</span>{/snippet}
      {#snippet end()}{#if !minimal}<Button
            variant="solid"
            size="control"
            disabled>Action</Button
          >{/if}{/snippet}
    </TopBar>
    <p class="px-8 pt-30 pb-8">
      Neutral content for observing the shared top bar.
    </p>
  </div>
{/snippet}

<Story name="With snippets" />
<Story name="Minimal" args={{ minimal: true }} />
<Story name="Hide on scroll" args={{ hideOnScroll: true }} />
<Story name="RTL" args={{ dir: "rtl" }} />
