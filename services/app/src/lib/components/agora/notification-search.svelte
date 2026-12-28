<script lang="ts">
  import { tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import type { Notifications } from "$state/agora/notifications.svelte.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import SearchField from "$ui/shared/search-field.svelte";
  import type { IconName } from "$ui/shared/view-types.js";

  import {
    notificationSearchTypes,
    notificationSuggestions,
  } from "./notification-search.js";

  let { inbox }: { inbox: Notifications } = $props();
  type Scope = NonNullable<Notifications["scope"]>;
  let input = $state<HTMLInputElement | null>(null);
  let chip = $state<HTMLButtonElement | null>(null);
  let selectedIcon = $state<IconName>("message");
  let open = $state(false);
  const suggestions = $derived(open ? notificationSuggestions(inbox) : []);

  async function select(
    suggestion?: ReturnType<typeof notificationSuggestions>[number],
  ) {
    open = false;
    const scope = suggestion?.scope;
    selectedIcon = suggestion?.icon ?? "message";
    inbox.setScope(scope);
    await tick();
    (chip ?? input)?.focus({ preventScroll: true });
  }

  function navigate(node: HTMLElement) {
    function leave(event: FocusEvent) {
      if (!(
        event.relatedTarget instanceof Node &&
        node.contains(event.relatedTarget)
      ))
        open = false;
    }
    function keydown(event: KeyboardEvent) {
      void navigateOptions(event);
    }
    async function navigateOptions(event: KeyboardEvent) {
      if (event.isComposing || !input || !inbox.search.trim()) return;
      if (
        event.key === "Escape" ||
        (event.key === "Enter" && event.target === input)
      ) {
        if (!open) return;
        event.preventDefault();
        input.focus();
        open = false;
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      open = true;
      await tick();
      const options = Array.from(node.querySelectorAll("button"));
      const index = options.findIndex((button) => button === event.target);
      const next =
        event.key === "ArrowDown"
          ? index + 1
          : index === -1
            ? options.length - 1
            : index - 1;
      (options[next] ?? input).focus();
    }
    node.addEventListener("focusout", leave);
    node.addEventListener("keydown", keydown);
    return () => {
      node.removeEventListener("focusout", leave);
      node.removeEventListener("keydown", keydown);
    };
  }
</script>

{#snippet label(scope: Scope)}
  <span class="grid min-w-0 flex-1 text-start">
    <bdi class="truncate">{scope.conversationTitle ?? scope.projectTitle}</bdi>
    {#if scope.conversationTitle}<bdi class="truncate text-xs text-ink-light"
        >{scope.projectTitle}</bdi
      >{/if}
  </span>
{/snippet}

<div class="relative min-w-0 flex-[1_1_18rem] [--search-field-width:100%]">
  {#if inbox.scope}
    <Button
      bind:ref={chip}
      size="control"
      variant="tinted-outline"
      class="w-full"
      onclick={() => select()}
    >
      <span class="sr-only">{m.history_clear()}:</span>
      <Icon name={inbox.scope.conversationSlugId ? selectedIcon : "folder"} />
      {@render label(inbox.scope)}
      <span class="icon-[lucide--x] size-4 shrink-0" aria-hidden="true"></span>
    </Button>
  {:else}
    <div {@attach navigate}>
      <SearchField
        label={m.notification_search()}
        maxlength={100}
        autocomplete="off"
        bind:ref={input}
        onfocus={() => (open = true)}
        onclick={() => (open = true)}
        bind:value={
          () => inbox.search,
          (value: string) => {
            open = true;
            inbox.setSearch({
              value,
              searchTypes: notificationSearchTypes(value.trim() || undefined),
            });
          }
        }
      />
      {#if suggestions.length}
        <div
          class="
            absolute inset-x-0 top-full z-30 mt-1 grid max-h-64 overflow-auto
            rounded-xl border border-sky-lighter bg-sky-white p-1 shadow-lg
          "
        >
          {#each suggestions as suggestion (suggestion.scope.conversationSlugId ? `activity:${suggestion.scope.conversationSlugId}` : `project:${suggestion.scope.projectSlugId}`)}
            <Button
              size="control"
              variant="quiet"
              class="min-w-0"
              onclick={() => select(suggestion)}
            >
              <Icon name={suggestion.icon} />
              {@render label(suggestion.scope)}
            </Button>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
</div>
