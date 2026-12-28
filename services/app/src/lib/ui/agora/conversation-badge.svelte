<script module lang="ts">
  import * as m from "#lib/paraglide/messages.js";

  import type { ConversationViewStatus } from "./view-types.js";

  const styles = {
    compact: {
      badge: "gap-1.5 rounded-md px-1.75 py-0.75 text-xs",
      tile: "-ms-1 rounded-sm p-1",
    },
    icon: {
      badge: "rounded-md",
      tile: "rounded-md p-(--conversation-icon-padding,6px)",
    },
  };
  const statuses = {
    open: { color: "bg-green-base", label: m.conversation_status_open },
    closed: { color: "bg-red-base", label: m.conversation_status_closed },
    draft: { color: "bg-sky-dark", label: m.project_workspace_activity_draft },
  } satisfies Record<
    ConversationViewStatus,
    { color: string; label: () => string }
  >;
</script>

<script lang="ts">
  import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";
  import ConversationGuidanceBadge from "$ui/shared/conversation-guidance-badge.svelte";
  import {
    conversationKinds,
    type ConversationViewKind,
  } from "$ui/shared/conversation-kinds.js";
  import Icon from "$ui/shared/icon.svelte";

  import { prioritizationMethodLabel } from "./prioritization-method.js";

  type Props =
    | {
        kind: ConversationViewKind;
        method?: PrioritizationMethod;
        variant?: keyof typeof styles | "inline" | "guidance";
        status?: never;
      }
    | {
        status: ConversationViewStatus;
        kind?: never;
        method?: never;
        variant?: never;
      };

  let props: Props = $props();

  const base =
    "inline-flex w-fit items-center whitespace-nowrap bg-sky-lightest text-ink-base";
</script>

{#if props.kind}
  {@const presentation = conversationKinds[props.kind]}
  {@const variant = props.variant ?? "compact"}
  {@const kindLabel = presentation.label()}
  {@const badgeMethod =
    props.kind === "prioritizing" ? props.method : undefined}
  {@const methodLabel = badgeMethod && prioritizationMethodLabel(badgeMethod)}
  {@const iconLabel =
    variant === "icon" || variant === "inline"
      ? methodLabel
        ? `${kindLabel}: ${methodLabel}`
        : kindLabel
      : methodLabel}
  {#if variant === "inline"}
    <Icon name={badgeMethod ?? props.kind} size={14} label={iconLabel} />
  {:else if variant === "guidance"}
    <ConversationGuidanceBadge
      kind={props.kind}
      icon={badgeMethod}
      {iconLabel}
    />
  {:else}
    <span class={[base, styles[variant].badge]}>
      <span
        class={[
          "inline-flex text-sky-white",
          styles[variant].tile,
          presentation.tileColor,
        ]}
      >
        <Icon name={badgeMethod ?? props.kind} size={14} label={iconLabel} />
      </span>
      {#if variant !== "icon"}
        <span>{kindLabel}</span>
      {/if}
    </span>
  {/if}
{:else}
  {@const status = statuses[props.status]}
  <span class={[base, "gap-1.5 rounded-md px-2.5 py-1.25 text-xs"]}>
    <span class={["size-1.5 rounded-full", status.color]}></span>
    {status.label()}
  </span>
{/if}
