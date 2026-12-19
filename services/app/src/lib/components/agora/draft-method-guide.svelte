<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { gatheringAnswerLimits } from "$logic/agora/gathering-format.js";
  import ConversationMethodPanel from "$ui/agora/conversation-method-panel.svelte";
  import GatheringAnswerList from "$ui/agora/gathering-answer-list.svelte";
  import type { ConversationMethodPanelProps } from "$ui/agora/view-types.js";
  import Field from "$ui/shared/field.svelte";
  import HelpComparisonCard from "$ui/shared/help-comparison-card.svelte";
  import HelpDialog from "$ui/shared/help-dialog.svelte";
  import Icon from "$ui/shared/icon.svelte";

  import type { ParticipationSettings } from "./conversation-settings.js";
  import ParticipantMappingOpinions from "./participant-mapping-opinions.svelte";

  type GatheringMode = Extract<
    ParticipationSettings,
    { kind: "gathering" }
  >["gatheringMode"];
  type VotingPresentation = Extract<
    ParticipationSettings,
    { kind: "polis" }
  >["votingPresentation"];
  let props: { dir: "ltr" | "rtl"; disabled?: boolean } & (
    | {
        kind: "gathering";
        selected: GatheringMode | undefined;
        onselect?: (value: GatheringMode) => void;
      }
    | {
        kind: "polis";
        selected: VotingPresentation;
        onselect: (value: VotingPresentation) => void;
      }
  ) = $props();
  const { kind, selected, disabled, dir } = $derived(props);
  function select(value: GatheringMode | VotingPresentation) {
    if (props.disabled) return;
    if (props.kind === "gathering") {
      if (value === "new" || value === "amend") props.onselect?.(value);
    } else if (value === "list" || value === "one_at_a_time")
      props.onselect(value);
  }
  const title = $derived(
    kind === "gathering"
      ? m.project_workspace_activity_type()
      : m.published_mapping_presentation(),
  );
  const methods = $derived<
    ConversationMethodPanelProps<GatheringMode | VotingPresentation>["items"]
  >(
    kind === "gathering"
      ? [
          {
            value: "new",
            label: m.project_detail_gathering(),
            description: m.project_detail_gathering_description(),
            icon: "message",
            disabled,
          },
          {
            value: "amend",
            label: m.gather_amend(),
            description: m.gather_amend_help(),
            icon: "gathering",
            disabled,
          },
        ]
      : [
          {
            value: "list",
            label: m.published_mapping_list(),
            description: m.published_mapping_list_help(),
            icon: "list",
            disabled,
          },
          {
            value: "one_at_a_time",
            label: m.published_mapping_one_at_a_time(),
            description: m.published_mapping_one_at_a_time_help(),
            icon: "panel",
            disabled,
          },
        ],
  );
  const statements = $derived(
    [m.demo_trees(), m.demo_buses(), m.demo_crossings()].map(
      (content, index) => ({
        id: String(index),
        content,
        identity: { kind: "seed" as const },
      }),
    ),
  );
  let open = $state(false);
  let exampleProposal = $derived(open ? m.demo_trees() : "");
</script>

<ConversationMethodPanel
  {title}
  items={methods}
  {selected}
  onselect={props.onselect ? select : undefined}
>
  {#snippet actions()}
    <HelpDialog {dir} {title} bind:open description={m.authoring_demo_help()}>
      <div
        class="
          grid gap-3
          md:grid-cols-2
        "
      >
        {#each methods as method (method.value)}
          <HelpComparisonCard
            title={method.label}
            description={method.description}
          >
            {#snippet icon()}<Icon name={method.icon} size={20} />{/snippet}
            {#if method.value === "new"}
              <div class="grid gap-4">
                <Field
                  label={m.gathering_format_proposal()}
                  multiline
                  bind:value={exampleProposal}
                  textareaProps={{
                    required: true,
                    maxlength: gatheringAnswerLimits.long,
                  }}
                />
                <div class="rounded-lg bg-sky-white p-3">
                  <h4 class="mb-2 font-semibold"
                    >{m.authoring_response_preview()}</h4
                  >
                  <GatheringAnswerList
                    fields={exampleProposal.trim()
                      ? [
                          {
                            fieldId: "proposal",
                            label: m.gathering_format_proposal(),
                            value: exampleProposal,
                          },
                        ]
                      : []}
                  />
                </div>
              </div>
            {:else if method.value === "amend"}
              <div class="grid gap-4">
                <dl class="rounded-lg bg-sky-white p-3">
                  <dt class="font-semibold">{m.gather_original()}</dt>
                  <dd>{m.demo_trees()}</dd>
                </dl>
                <Field
                  label={m.authoring_edit_response()}
                  multiline
                  value={m.demo_trees()}
                  textareaProps={{ maxlength: gatheringAnswerLimits.long }}
                />
              </div>
            {:else}
              <ParticipantMappingOpinions
                published={statements}
                votingPresentation={method.value}
                localSubmissions={[]}
                filter="discover"
                activityOpen
                paused={false}
                onboardingRequired={false}
                allowParticipation={() => true}
                editSubmission={() => false}
                deleteOpinion={() => false}
                focusFallback={() => undefined}
              />
            {/if}
          </HelpComparisonCard>
        {/each}
      </div>
    </HelpDialog>
  {/snippet}
</ConversationMethodPanel>
