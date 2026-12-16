<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import type { LinkedConversationSuggestion } from "$logic/agora/linked-conversation.js";
  import type { LinkedConversationPickerOpening } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import Spinner from "$ui/shared/spinner.svelte";

  let {
    suggestions,
    creating,
    disabled,
    headingLevel = 4,
    oncreate,
    ondismiss,
  }: {
    suggestions: readonly LinkedConversationSuggestion[];
    creating?: LinkedConversationSuggestion["targetType"];
    disabled: boolean;
    headingLevel?: 2 | 4;
    oncreate: (input: LinkedConversationPickerOpening) => void;
    ondismiss: (event: MouseEvent) => void;
  } = $props();

  const headingId = $props.id();
  const messages = {
    gathering: {
      action: m.linked_conversation_project_create_amendment,
      prompt: m.linked_conversation_project_amend,
    },
    polis: {
      action: m.linked_conversation_project_create_mapping,
      prompt: m.linked_conversation_project_map,
    },
    prioritizing: {
      action: m.linked_conversation_project_create_prioritizing,
      prompt: m.linked_conversation_project_rank,
    },
  } satisfies Record<
    LinkedConversationSuggestion["targetType"],
    { action: () => string; prompt: () => string }
  >;
</script>

{#snippet dismissButton()}
  <Button
    variant="quiet"
    size="icon"
    class="-me-2 size-11"
    aria-label={m.linked_conversation_project_dismiss()}
    {disabled}
    onclick={ondismiss}
  >
    <span class="icon-[lucide--x] size-4" aria-hidden="true"></span>
  </Button>
{/snippet}

{#if suggestions.length}
  <section
    aria-labelledby={headingId}
    class="
      @container/next min-w-0 rounded-lg bg-sky-lightest text-sm text-ink-base
    "
  >
    <div
      class="
        grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 px-3
        pb-3
        @xl/next:grid-cols-[auto_minmax(0,1fr)_auto] @xl/next:gap-x-3
        @xl/next:py-1
      "
    >
      <svelte:element
        this={headingLevel === 4 ? "h4" : "h2"}
        id={headingId}
        class="flex min-w-0 items-center gap-2 font-semibold wrap-anywhere"
      >
        <span
          class="
            icon-[lucide--wand-sparkles] size-4 shrink-0 text-primary-base
          "
          aria-hidden="true"
        ></span>
        {m.linked_conversation_project_next()}
      </svelte:element>
      <!-- Keep the visible dismiss button in tab order: header on narrow cards,
           after the suggestions on wide cards. -->
      <div
        class="
          flex
          @xl/next:hidden
        ">{@render dismissButton()}</div
      >
      <ul
        class="
          col-span-full grid min-w-0 gap-2
          @xl/next:col-span-1 @xl/next:gap-0
        "
      >
        {#each suggestions as suggestion, i (suggestion.targetType)}
          {@const loading = creating === suggestion.targetType}
          {@const actionId = `${headingId}-${suggestion.targetType}`}
          {@const { action, prompt } = messages[suggestion.targetType]}
          <li
            class={[
              "relative min-w-0",
              suggestions.length > 1 && "@xl/next:ps-9",
            ]}
          >
            {#if suggestions.length > 1}
              {#if i === 0}
                <span
                  aria-hidden="true"
                  class="
                    absolute inset-s-0 bottom-0 hidden w-3 border-t
                    border-dashed border-sky-dark
                    @xl/next:block
                  "
                ></span>
              {/if}
              <span
                aria-hidden="true"
                class={[
                  `
                    pointer-events-none absolute inset-s-3 hidden h-1/2 w-4
                    border-s border-dashed border-sky-dark
                    @xl/next:block
                  `,
                  i === 0
                    ? "bottom-0 rounded-ss-md border-t"
                    : "top-0 rounded-es-md border-b",
                ]}
              ></span>
              <span
                aria-hidden="true"
                class="
                  absolute inset-s-6 top-1/2 icon-[lucide--chevron-right] hidden
                  size-2 -translate-y-1/2 text-sky-dark
                  @xl/next:block
                  rtl:rotate-180
                "
              ></span>
            {/if}
            <Button
              variant="unstyled"
              class="
                group grid min-h-11 w-full min-w-0 cursor-pointer
                grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1
                rounded-lg border border-sky-lighter bg-sky-white px-3 py-2
                text-start leading-snug wrap-anywhere whitespace-normal
                focus-visible:outline-2 focus-visible:outline-offset-2
                focus-visible:outline-primary-base
                enabled:hover:border-sky-base
                disabled:cursor-not-allowed disabled:opacity-60
                @xl/next:block @xl/next:rounded-sm @xl/next:border-0
                @xl/next:bg-transparent @xl/next:px-0 @xl/next:py-1
                @xl/next:pointer-fine:min-h-9
              "
              aria-labelledby={actionId}
              aria-describedby={`${actionId}-prompt`}
              {loading}
              disabled={disabled && !loading}
              onclick={(event: MouseEvent & { currentTarget: HTMLElement }) => {
                oncreate({ option: suggestion, opener: event.currentTarget });
              }}
            >
              <span
                id={`${actionId}-prompt`}
                class="
                  col-start-1 row-start-2 text-xs
                  @xl/next:text-sm
                ">{prompt()}</span
              >
              <span
                id={actionId}
                class="
                  col-start-1 row-start-1 font-semibold text-primary-dark
                  group-enabled:group-hover:underline
                "
                >{action()}{#if loading}<span
                    class="ms-2 inline-flex align-middle"><Spinner /></span
                  >{/if}</span
              >
              <span
                aria-hidden="true"
                class="
                  col-start-2 row-span-2 row-start-1
                  icon-[lucide--chevron-right] size-4 text-primary-dark
                  @xl/next:hidden
                  rtl:rotate-180
                "
              ></span>
            </Button>
          </li>
        {/each}
      </ul>
      <div
        class="
          hidden
          @xl/next:flex
        ">{@render dismissButton()}</div
      >
    </div>
  </section>
{/if}
