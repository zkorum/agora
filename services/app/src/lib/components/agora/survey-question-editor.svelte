<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import FieldLabel from "$ui/shared/field-label.svelte";

  let {
    scope,
    index,
    prompt,
    format,
    expanded,
    disabled,
    invalid,
    ontoggle,
    onremove,
    orderControls,
    children,
  }: {
    scope: "conversation" | "project";
    index: number;
    prompt: string;
    format: string;
    expanded: boolean;
    disabled: boolean;
    invalid: boolean;
    ontoggle: () => void;
    onremove?: () => void;
    orderControls?: Snippet;
    children: Snippet;
  } = $props();

  const id = $props.id();
  const number = $derived(formatExactAmount(index + 1));
  const name = $derived(m.project_survey_question({ number }));
</script>

<fieldset
  aria-label={name}
  {disabled}
  class="
    min-w-0 rounded-xl bg-sky-lightest px-3 py-2 wrap-anywhere
    @sm/survey:px-4
  "
>
  {#if onremove}
    <div
      class={[
        "flex items-center",
        scope === "conversation" &&
          "@max-sm/survey:flex-col @max-sm/survey:items-stretch",
      ]}
    >
      <Button
        variant="quiet"
        size="control"
        class="
          min-h-11 min-w-0 flex-1 justify-start px-1 text-start
          whitespace-normal
        "
        aria-controls={id}
        aria-expanded={expanded}
        onclick={ontoggle}
      >
        <span
          aria-hidden="true"
          class={[
            "icon-[lucide--chevron-down] size-5 shrink-0",
            expanded && "rotate-180",
          ]}
        ></span>
        <span
          class="
            grid min-w-0 grid-cols-1 gap-0.5 wrap-anywhere whitespace-normal
          "
        >
          {#if expanded}
            <FieldLabel text={name} required />
          {:else}
            <span
              class={[
                "line-clamp-2",
                invalid ? "text-red-darkest" : "text-ink-light",
              ]}
            >
              {#if invalid}
                <span
                  class="icon-[lucide--circle-alert] size-4 align-middle"
                  aria-hidden="true"
                ></span>
              {/if}
              {name} · {format}
            </span>
            {#if prompt.trim()}
              <span
                class="line-clamp-2 text-base wrap-anywhere whitespace-normal"
                dir="auto">{prompt}</span
              >
            {/if}
          {/if}
        </span>
      </Button>
      <div
        class={[
          "flex items-center justify-end",
          scope === "conversation" && !expanded && "@max-sm/survey:hidden",
        ]}
      >
        {@render orderControls?.()}
        <Button
          variant="quiet"
          size="icon"
          class="size-11"
          aria-label={m.project_survey_remove_question({ number })}
          onclick={onremove}
        >
          <span class="icon-[lucide--trash-2] size-4" aria-hidden="true"></span>
        </Button>
      </div>
    </div>
  {/if}
  <div
    {id}
    hidden={!expanded}
    class={[
      `
        min-w-0 grid-cols-1 gap-3 py-2
        @2xl/survey:gap-4
      `,
      expanded && "grid",
    ]}
  >
    {@render children()}
  </div>
</fieldset>
