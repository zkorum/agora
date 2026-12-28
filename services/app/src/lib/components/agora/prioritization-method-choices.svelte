<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";
  import { prioritizationMethodChoices } from "$ui/agora/prioritization-method.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import Spinner from "$ui/shared/spinner.svelte";

  let props: {
    id: string;
    onpreview: (choice: {
      method: PrioritizationMethod;
      trigger: HTMLElement;
    }) => void;
  } & (
    | { variant: "guide"; selectedMethod: PrioritizationMethod | undefined }
    | { variant: "examples"; loadingMethod: PrioritizationMethod | undefined }
  ) = $props();

  const examples = $derived(props.variant === "examples");
  const methods = $derived(prioritizationMethodChoices());
</script>

<ul
  aria-label={examples ? m.authoring_methods() : undefined}
  class="
    grid gap-2
    @2xl/methods:grid-cols-3 @2xl/methods:gap-3
  "
>
  {#each methods as method (method.value)}
    {@const current =
      props.variant === "guide" && props.selectedMethod === method.value}
    {@const loading =
      props.variant === "examples" && props.loadingMethod === method.value}
    {@const id = `${props.id}-${method.value}`}
    {@const labelId = examples ? `${id}-label` : id}
    <li class="min-w-0">
      <Button
        id={examples ? id : undefined}
        variant="unstyled"
        class="
          grid size-full cursor-pointer grid-cols-[auto_1fr_auto] items-center
          gap-3 rounded-xl border border-sky-lighter bg-sky-white p-3 text-start
          hover:border-primary-base
          focus-visible:outline-2 focus-visible:-outline-offset-2
          focus-visible:outline-primary-base
          @2xl/methods:content-start @2xl/methods:p-4
        "
        aria-haspopup={examples ? "dialog" : undefined}
        aria-current={current ? "true" : undefined}
        aria-labelledby={labelId}
        aria-describedby={current
          ? `${labelId}-status ${labelId}-description`
          : `${labelId}-description`}
        {loading}
        onclick={(event: MouseEvent & { currentTarget: HTMLElement }) => {
          props.onpreview({
            method: method.value,
            trigger: event.currentTarget,
          });
        }}
      >
        <span
          class="
            grid size-9 place-items-center rounded-[10px] bg-primary-lightest
            text-primary-dark
          "
        >
          <Icon name={method.icon} size={20} />
        </span>
        <span
          class="
            min-w-0 wrap-anywhere
            @2xl/methods:col-span-full @2xl/methods:row-start-2
          "
        >
          <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span id={labelId} class="text-base font-semibold text-ink-dark">
              {examples || method.value === "qv"
                ? method.label
                : method.value === "pairwise"
                  ? m.authoring_pair_short()
                  : m.authoring_best_short()}
            </span>
            {#if current}
              <span
                id={`${labelId}-status`}
                class="
                  rounded-chip bg-primary-lightest px-2 py-0.5 text-xs
                  font-medium text-primary-dark
                ">{m.authoring_selected_in_setup()}</span
              >
            {/if}
          </span>
          <span
            id={`${labelId}-description`}
            class="mt-1 block text-sm text-ink-light"
          >
            {examples
              ? method.description
              : method.value === "pairwise"
                ? m.authoring_pair_help()
                : method.value === "bws"
                  ? m.authoring_best_help()
                  : m.authoring_qv_guide()}
          </span>
        </span>
        <span class="col-start-3 row-start-1 grid place-items-center">
          {#if loading}
            <Spinner />
          {:else}
            <Icon name="chevronForward" size={16} />
          {/if}
        </span>
      </Button>
    </li>
  {/each}
</ul>
