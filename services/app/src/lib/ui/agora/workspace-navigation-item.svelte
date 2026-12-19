<script lang="ts">
  import { Collapsible } from "bits-ui";

  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  import NavigationIcon from "./navigation-icon.svelte";
  import type {
    WorkspaceActive,
    WorkspaceNavigationItem,
    WorkspaceProjectLink,
  } from "./view-types.js";
  import WorkspaceProjectSubtitle from "./workspace-project-subtitle.svelte";

  let {
    item,
    dir,
    active,
    collapsed,
    projects,
    onfollow,
    oncreateproject,
    expanded,
    onExpandedChange,
  }: {
    item: WorkspaceNavigationItem;
    dir: "ltr" | "rtl";
    active: WorkspaceActive;
    collapsed: boolean;
    projects: readonly WorkspaceProjectLink[];
    onfollow: () => void;
    oncreateproject: ((opener: HTMLElement) => void) | undefined;
    expanded: boolean;
    onExpandedChange: (open: boolean) => void;
  } = $props();
  const hasProjects = $derived(item.id === "projects" && !collapsed);
  const navigationClass = $derived([
    "flex w-full min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-[inherit] bg-transparent text-start text-sm leading-5.25 font-medium tracking-ui text-inherit focus-visible:outline-2 focus-visible:outline-primary-base focus-visible:outline-offset-2 disabled:cursor-not-allowed",
    collapsed
      ? "justify-center px-4 py-3"
      : "py-4 ps-3 md:[@media(max-height:640px)]:h-11 md:[@media(max-height:640px)]:py-0",
    !collapsed && !hasProjects && "pe-3",
  ]);
  const projectLinkClass =
    "min-h-11 rounded-xl bg-transparent px-3 py-1 text-start text-sm/5 font-medium tracking-ui text-ink-base hover:bg-sky-lighter aria-[current=page]:bg-sky-lighter aria-[current=page]:font-semibold focus-visible:outline-2 focus-visible:outline-primary-base focus-visible:outline-offset-2 disabled:cursor-not-allowed";
</script>

{#snippet navigationRow()}
  <div
    class={[
      `
        flex shrink-0 items-center rounded-xl
        hover:bg-sky-lighter
      `,
      collapsed ? "min-h-10" : "min-h-[53px]",
      !collapsed && "md:[@media(max-height:640px)]:min-h-11",
      active === item.id ? "bg-sky-lighter text-ink-base" : "text-ink-light",
    ]}
  >
    {#if item.destination.kind === "link"}
      <Button
        variant="unstyled"
        class={[navigationClass, "relative"]}
        href={item.destination.href}
        aria-current={active === item.id ? "page" : undefined}
        aria-label={item.badge ? `${item.label} (${item.badge})` : item.label}
        title={collapsed ? item.label : undefined}
        onclick={onfollow}
      >
        <NavigationIcon name={item.icon} {dir} />
        <span class={collapsed ? "hidden" : "truncate"}>{item.label}</span>
        {#if item.badge}
          <span
            class={[
              "rounded-full bg-primary-base text-white",
              collapsed
                ? "absolute inset-e-1 top-1 px-1 text-[10px]/3.5"
                : "ms-auto px-2 text-xs font-semibold",
            ]}
            aria-hidden="true">{item.badge}</span
          >
        {/if}
      </Button>
    {:else}
      <Button
        variant="unstyled"
        class={navigationClass}
        disabled={item.destination.kind === "unavailable"}
        aria-current={active === item.id ? "page" : undefined}
        aria-label={item.label}
        title={collapsed ? item.label : undefined}
        onclick={() => {
          if (item.destination.kind === "action") {
            item.destination.onselect();
            onfollow();
          }
        }}
      >
        <NavigationIcon name={item.icon} {dir} />
        <span class={collapsed ? "hidden" : "truncate"}>{item.label}</span>
      </Button>
    {/if}
    {#if hasProjects}
      <Collapsible.Trigger
        class="
          me-1 grid size-11 shrink-0 cursor-pointer place-items-center
          rounded-lg bg-transparent
          focus-visible:outline-2 focus-visible:outline-offset-2
          focus-visible:outline-primary-base
        "
        aria-label={m.app_nav_toggle_projects()}
      >
        <NavigationIcon name="chevron" open={expanded} {dir} />
      </Collapsible.Trigger>
    {/if}
  </div>
{/snippet}

{#if hasProjects}
  <Collapsible.Root
    bind:open={() => expanded, onExpandedChange}
    class="flex flex-col"
  >
    {@render navigationRow()}
    <Collapsible.Content
      class="
        ms-3 mt-2 flex-col
        data-[state=open]:flex
        md:[@media(max-height:640px)]:mt-1
      "
    >
      {#if projects.length > 0}
        <div class="p-1" role="region" aria-label={m.app_nav_projects()}>
          <ul class="m-0 list-none p-0">
            {#each projects as project (project.value)}
              <li>
                <Button
                  variant="unstyled"
                  class={[
                    projectLinkClass,
                    "group/project flex w-full flex-col justify-center gap-0.5",
                  ]}
                  href={project.href}
                  disabled={project.href === undefined}
                  title={project.label}
                  aria-current={typeof active === "object" &&
                  active.projectHref === project.href
                    ? "page"
                    : undefined}
                  onclick={onfollow}
                >
                  <span class="truncate"><bdi>{project.label}</bdi></span>
                  <WorkspaceProjectSubtitle
                    managingOrganizationNames={project.managingOrganizationNames}
                  />
                </Button>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
      <Button
        variant="unstyled"
        class={[
          projectLinkClass,
          "mx-1 flex w-[calc(100%-8px)] shrink-0 items-center gap-2 truncate",
        ]}
        disabled={oncreateproject === undefined}
        onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) => {
          oncreateproject?.(event.currentTarget);
          onfollow();
        }}
      >
        <NavigationIcon name="plus" {dir} />
        {m.app_nav_new_project()}
      </Button>
    </Collapsible.Content>
  </Collapsible.Root>
{:else}
  {@render navigationRow()}
{/if}
