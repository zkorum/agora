<script lang="ts" generics="Value extends string">
  import { flushSync, type Snippet } from "svelte";

  import Tabs, { type Tab } from "./tabs.svelte";

  let {
    tabs,
    initialValue,
    label,
    dir,
    panel: example,
  }: {
    tabs: readonly Tab<Value>[];
    initialValue: NoInfer<Value>;
    label: string;
    dir: "ltr" | "rtl";
    panel: Snippet<[NoInfer<Value>, boolean]>;
  } = $props();

  let selected = $derived(initialValue);
  let sideBySide = $state(false);
  let visited = $state.raw<readonly Value[]>([]);
  let tabsRef = $state<HTMLElement | null>(null);

  function resize(width: number) {
    // Two 400px examples and the 12px gap must fit the dialog body.
    const fitsBoth = width >= 812;
    if (fitsBoth === sideBySide) return;
    const focused = document.activeElement;
    if (!fitsBoth) {
      // Keep both examples mounted when switching back to tabs.
      visited = tabs.map(({ value }: { value: Value }) => value);
      sideBySide = false;
      return;
    }

    const tab = tabsRef?.contains(focused) ? focused : undefined;
    const panelId = tab?.getAttribute("aria-controls");
    const panel = panelId && document.getElementById(panelId);
    if (panel) {
      // The focused tab can differ from the selected tab. Reveal its panel
      // before focusing it; otherwise the browser ignores focus on hidden DOM.
      flushSync(() => (sideBySide = true));
      panel.focus({ preventScroll: true });
    } else {
      sideBySide = true;
    }
  }

  function select(value: Value) {
    if (value === selected) return;
    if (!sideBySide) {
      if (!visited.includes(selected)) visited = [...visited, selected];
      tabsRef?.closest("[data-dialog-scroll-body]")?.scrollTo({ top: 0 });
    }
    selected = value;
  }
</script>

<div bind:clientWidth={null, resize} class="min-w-0">
  <Tabs
    {label}
    appearance="pills"
    {tabs}
    value={selected}
    onValueChange={select}
    rootProps={{ dir }}
    showAllPanels={sideBySide}
    keepMounted={visited}
    bind:tabsRef
  >
    {#snippet layout(list: Snippet, panels: Snippet)}
      {#if !sideBySide}
        <div class="sticky top-0 z-10 bg-sky-lightest pb-2">
          {@render list()}
        </div>
      {/if}
      <div
        class={sideBySide ? "grid grid-cols-2 items-start gap-3" : undefined}
      >
        {@render panels()}
      </div>
    {/snippet}
    {#snippet panel(value: Value)}
      {@render example(value, sideBySide || selected === value)}
    {/snippet}
  </Tabs>
</div>
