<script lang="ts">
  import { Label } from "bits-ui";
  import type { Snippet } from "svelte";
  import type { Attachment } from "svelte/attachments";

  import * as m from "#lib/paraglide/messages.js";
  import { fileImagePreview } from "$logic/shared/file-image-preview.js";

  import Button from "./button.svelte";
  import FieldLabel from "./field-label.svelte";

  const generatedId = $props.id();
  let {
    id = generatedId,
    label,
    hideLabel = false,
    value,
    onValueChange,
    disabled = false,
    maxBytes = 5 * 1024 * 1024,
    dropArea,
    hint,
    hasImage = false,
    alternativeSelection,
    actions,
    renderPreview,
    onPendingChange,
  }: {
    id?: string;
    label: string;
    hideLabel?: boolean;
    value: File | undefined;
    onValueChange: (file: File | undefined) => void;
    disabled?: boolean;
    maxBytes?: number;
    dropArea?: {
      label: string;
      types: readonly string[];
      requirements: string;
      compactPreview?: "beside" | "above";
    };
    hint?: string;
    hasImage?: boolean;
    /** A separate picker can replace the image without canceling a file decode on refresh. */
    alternativeSelection?: string;
    actions?: Snippet;
    renderPreview?: Snippet<[Attachment<HTMLImageElement> | undefined]>;
    onPendingChange?: (pending: boolean) => void;
  } = $props();

  const acceptedTypes = $derived(
    dropArea?.types ?? [
      "image/png",
      "image/jpeg",
      "image/gif",
      "image/webp",
      "image/avif",
    ],
  );
  type Issue = "invalid" | "unreadable";
  const savedImage = $derived(
    alternativeSelection === undefined ? hasImage : undefined,
  );
  const selection = $derived({
    value,
    disabled,
    maxBytes,
    savedImage,
    acceptedTypes,
  });
  const errorScope = $derived({ selection, alternativeSelection });
  const previewScope = $derived({ file: value, maxBytes });
  let failure = $state.raw<{ scope: typeof errorScope; issue: Issue }>();
  let failedPreview = $state.raw<typeof previewScope>();
  let pending: { scope: typeof selection; dispose: () => void } | undefined;
  let input: HTMLInputElement | undefined;
  const previewIssue = $derived(
    previewScope.file && !isAllowed(previewScope.file)
      ? "invalid"
      : failedPreview === previewScope
        ? "unreadable"
        : undefined,
  );
  const issue = $derived(
    (failure?.scope === errorScope ? failure.issue : undefined) ?? previewIssue,
  );
  const requirements = $derived(
    dropArea?.requirements ??
      m.image_picker_invalid({ maxSizeMb: maxBytes / (1024 * 1024) }),
  );
  const showRequirements = $derived(
    (renderPreview !== undefined || !hint) && issue !== "invalid",
  );
  const compact = $derived(dropArea?.compactPreview);
  const action = $derived(
    dropArea && !compact
      ? dropArea.label
      : value || hasImage
        ? m.image_picker_replace()
        : m.image_picker_choose(),
  );
  const error = $derived(
    issue === "invalid"
      ? requirements
      : issue === "unreadable"
        ? m.image_picker_unreadable()
        : undefined,
  );
  const describedby = $derived(
    [
      hint && `${id}-hint`,
      compact && `${id}-drop`,
      value && !previewIssue && `${id}-filename`,
      showRequirements && `${id}-requirements`,
      error && `${id}-error`,
    ]
      .filter(Boolean)
      .join(" "),
  );

  function trackCandidate(
    scope: typeof selection,
  ): Attachment<HTMLInputElement> {
    return () => () => {
      if (pending?.scope === scope) pending.dispose();
    };
  }
  const attachInput: Attachment<HTMLInputElement> = (node) => {
    input = node;
    return () => {
      input = undefined;
      pending?.dispose();
    };
  };

  function isAllowed(file: File): boolean {
    return (
      acceptedTypes.includes(file.type) &&
      file.size > 0 &&
      file.size <= maxBytes
    );
  }

  function isPending(dispose: () => void): boolean {
    return pending?.dispose === dispose;
  }

  function select(event: Event & { currentTarget: HTMLInputElement }) {
    const file = event.currentTarget.files?.item(0);
    // Reset only the native picker so choosing the same file again emits change.
    event.currentTarget.value = "";
    void chooseFile(file);
  }
  async function chooseFile(file: File | null | undefined): Promise<void> {
    if (!file || disabled) return;
    pending?.dispose();
    failure = undefined;
    const scope = selection;
    if (!isAllowed(file)) {
      failure = { scope: errorScope, issue: "invalid" };
      return;
    }

    const candidate = new Image();
    const url = URL.createObjectURL(file);
    function dispose(): void {
      if (!isPending(dispose)) return;
      pending = undefined;
      candidate.removeAttribute("src");
      URL.revokeObjectURL(url);
      onPendingChange?.(false);
    }
    pending = { scope, dispose };
    onPendingChange?.(true);
    candidate.src = url;

    try {
      await candidate.decode();
      if (!isPending(dispose) || scope !== selection) return;
    } catch {
      if (isPending(dispose) && scope === selection) {
        failure = { scope: errorScope, issue: "unreadable" };
      }
      return;
    } finally {
      dispose();
    }
    onValueChange(file);
  }

  function preview(scope: typeof previewScope): Attachment<HTMLImageElement> {
    return (image) => {
      const { file } = scope;
      if (!file) return;
      function handleError(): void {
        if (
          scope === previewScope &&
          image.complete &&
          image.naturalWidth === 0
        ) {
          failedPreview = scope;
        }
      }
      image.addEventListener("error", handleError);
      const release = fileImagePreview(file)(image);
      return () => {
        image.removeEventListener("error", handleError);
        release?.();
      };
    };
  }
</script>

{#snippet previewImage()}
  {@render renderPreview?.(
    value && !previewIssue ? preview(previewScope) : undefined,
  )}
{/snippet}

{#snippet controls()}
  <div class="flex min-w-0 flex-col gap-2 text-sm text-ink-base">
    <Label.Root for={id} class={hideLabel ? "sr-only" : undefined}>
      <FieldLabel id={`${id}-label`} text={label} />
    </Label.Root>
    {#snippet hintText(text: string)}
      <small class="text-xs wrap-anywhere text-ink-light" id={`${id}-hint`}
        >{text}</small
      >
    {/snippet}
    {#if renderPreview}
      {#if hint}{@render hintText(hint)}{/if}
      {#if compact !== "beside"}{@render previewImage()}{/if}
    {/if}
    {#if compact && dropArea}
      <span class="sr-only" id={`${id}-drop`}>{dropArea.label}</span>
    {/if}
    <div class="flex flex-wrap items-center gap-3">
      <div
        class={[
          `
            relative overflow-hidden rounded-lg border border-sky-light
            focus-within:outline-2 focus-within:outline-offset-2
            focus-within:outline-primary-base
            has-[:focus:not(:focus-visible)]:outline-none
            data-disabled:opacity-50
          `,
          compact
            ? `
              flex min-h-10 max-w-full items-center gap-2 border-dashed
              bg-primary-lightest px-3 py-2 font-medium wrap-anywhere
              text-primary-dark
              hover:border-primary-base
            `
            : "bg-sky-white px-4 py-3",
          dropArea &&
            !compact &&
            "grid min-h-20 flex-1 place-content-center border-dashed",
        ]}
        data-disabled={disabled ? "" : undefined}
      >
        {#if compact}
          <span class="icon-[lucide--upload] size-4 shrink-0" aria-hidden="true"
          ></span>
        {/if}
        <span id={`${id}-action`} aria-hidden="true">{action}</span>
        <input
          class="
            absolute inset-0 size-full cursor-pointer opacity-0
            disabled:cursor-not-allowed
          "
          {id}
          type="file"
          title={compact ? dropArea?.label : undefined}
          accept={acceptedTypes.join(",")}
          {disabled}
          aria-labelledby={`${id}-action ${id}-label`}
          aria-describedby={describedby}
          aria-invalid={error ? "true" : undefined}
          onchange={select}
          ondragover={dropArea
            ? (event) => {
                event.preventDefault();
              }
            : undefined}
          ondrop={dropArea
            ? (event) => {
                event.preventDefault();
                void chooseFile(event.dataTransfer?.files.item(0));
              }
            : undefined}
          {@attach attachInput}
          {@attach trackCandidate(selection)}
        />
      </div>
      {#if actions}
        {@render actions()}
      {:else if value}
        <Button
          variant="quiet"
          {disabled}
          aria-label={m.image_picker_remove_label({ label })}
          onclick={() => {
            pending?.dispose();
            failure = undefined;
            input?.focus();
            onValueChange(undefined);
          }}>{m.image_picker_remove()}</Button
        >
      {/if}
    </div>
    {#if !renderPreview && hint}{@render hintText(hint)}{/if}
    {#if showRequirements}<small
        class="text-xs wrap-anywhere text-ink-light"
        id={`${id}-requirements`}>{requirements}</small
      >{/if}
    {#if renderPreview}
      <div class="empty:absolute" role="status">
        {#if value && !previewIssue}<small
            id={`${id}-filename`}
            class="text-xs wrap-anywhere text-ink-light">{value.name}</small
          >{/if}
      </div>
    {:else}
      {#if value && !previewIssue}
        <figure class="m-0 flex items-center gap-3">
          <img
            class="size-20 rounded-lg object-contain"
            {@attach preview(previewScope)}
            alt={m.image_picker_preview({ label })}
          />
          <figcaption
            id={`${id}-filename`}
            class="text-xs wrap-anywhere text-ink-light"
          >
            {value.name}
          </figcaption>
        </figure>
      {/if}
    {/if}
    {#if error}<small
        id={`${id}-error`}
        class="text-xs wrap-anywhere text-red-darkest"
        role="alert">{error}</small
      >{/if}
  </div>
{/snippet}

{#if compact === "beside"}
  <div class="flex min-w-0 flex-wrap items-center gap-4">
    {@render previewImage()}
    <div class="min-w-0 grow basis-48">
      {@render controls()}
    </div>
  </div>
{:else}
  {@render controls()}
{/if}
