<script lang="ts">
  import dropdownIcon from "#lib/assets/agora/project-creation/dropdown.svg";
  import guestIcon from "#lib/assets/agora/project-creation/guest.svg";
  import * as m from "#lib/paraglide/messages.js";
  import type { CreateProjectInput } from "$logic/agora/project-creation.js";
  import HelpComparisonCard from "$ui/shared/help-comparison-card.svelte";
  import HelpDialog from "$ui/shared/help-dialog.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import Select from "$ui/shared/select.svelte";
  import type { IconName, SelectItem } from "$ui/shared/view-types.js";

  import {
    projectParticipationModeChoices,
    projectParticipationModeLabel,
  } from "./project-presentation.js";

  type ParticipationMode = CreateProjectInput["authentication"];
  type ModeItem = SelectItem<ParticipationMode | "inherit"> & {
    icon: IconName;
  };
  type Props = {
    dir: "ltr" | "rtl";
    disabled: boolean;
    allowStrong: boolean;
  } & (
    | {
        heading: "h2" | "h3";
        projectDefault?: never;
        value: ParticipationMode;
        onchange: (value: ParticipationMode) => void;
      }
    | {
        heading?: never;
        projectDefault: ParticipationMode;
        value: ParticipationMode | undefined;
        onchange: (value: ParticipationMode | undefined) => void;
      }
  );

  let props: Props = $props();
  const id = $props.id();
  const choices = $derived(projectParticipationModeChoices(props.allowStrong));
  const items = $derived<readonly ModeItem[]>(
    props.projectDefault === undefined
      ? choices
      : [
          {
            value: "inherit",
            icon: "folder",
            label: m.conversation_settings_inherit_value({
              value: projectParticipationModeLabel(props.projectDefault),
            }),
          },
          ...choices,
        ],
  );

  function change(value: ModeItem["value"] | undefined) {
    if (value === "inherit") {
      if (props.projectDefault !== undefined) props.onchange(undefined);
    } else if (value !== undefined) {
      props.onchange(value);
    }
  }
</script>

<div
  class={["grid w-full min-w-0 gap-2", props.heading && "sm:gap-6"]}
  dir={props.dir}
>
  <div
    class={[
      "flex flex-wrap items-center justify-between gap-2",
      props.heading && "sm:items-start",
    ]}
  >
    {#if props.heading}
      <div
        class="
          contents wrap-anywhere
          sm:flex sm:min-w-0 sm:flex-1 sm:flex-col sm:gap-1
        "
      >
        <svelte:element
          this={props.heading}
          id={`${id}-label`}
          class="
            m-0 text-lg/6 font-semibold tracking-ui text-ink-darker
            max-sm:min-w-0 max-sm:flex-auto
          "
        >
          {m.project_create_authentication()}
        </svelte:element>
        <p
          id={`${id}-description`}
          class="
            m-0 text-base leading-[1.4] tracking-ui text-ink-light
            max-sm:order-last max-sm:w-full
          "
        >
          {m.project_create_authentication_description()}
        </p>
      </div>
    {:else}
      <label
        id={`${id}-label`}
        for={id}
        class="
          min-w-0 flex-auto text-sm font-medium wrap-anywhere text-ink-base
        "
      >
        {m.project_create_authentication()}
      </label>
    {/if}
    <HelpDialog
      title={m.project_workspace_help_choose()}
      description={m.participation_mode_help_description()}
      dir={props.dir}
      disabled={props.disabled}
      showMobileTriggerLabel
    >
      <div
        class="
          grid divide-sky-lighter
          max-sm:divide-y
          sm:grid-cols-2 sm:gap-3
        "
      >
        {#each choices as choice (choice.value)}
          <HelpComparisonCard
            mobileRow
            title={choice.label}
            description={choice.help()}
          >
            {#snippet icon()}<Icon name={choice.icon} size={20} />{/snippet}
          </HelpComparisonCard>
        {/each}
      </div>
    </HelpDialog>
  </div>
  <Select
    type="single"
    variant="field"
    {items}
    dir={props.dir}
    disabled={props.disabled}
    placeholder={m.project_create_authentication()}
    value={props.value ?? "inherit"}
    onValueChange={change}
    rootProps={props.heading
      ? { name: "authentication", required: true }
      : undefined}
    triggerProps={{
      id,
      "aria-labelledby": `${id}-label`,
      "aria-describedby": props.heading ? `${id}-description` : undefined,
    }}
  >
    {#snippet leading(item: ModeItem | undefined)}
      {#if item?.value === "guest"}
        <img src={guestIcon} class="size-5 shrink-0" alt="" />
      {:else if item}
        <Icon name={item.icon} size={20} />
      {/if}
    {/snippet}
    {#snippet indicator()}<img
        src={dropdownIcon}
        class="size-5 shrink-0"
        alt=""
      />{/snippet}
  </Select>
</div>
