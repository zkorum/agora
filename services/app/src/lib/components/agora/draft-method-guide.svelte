<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { gatheringAnswerLimits } from "$logic/agora/gathering-format.js";
  import GatheringAnswerList from "$ui/agora/gathering-answer-list.svelte";
  import Field from "$ui/shared/field.svelte";
  import HelpComparisonCard from "$ui/shared/help-comparison-card.svelte";
  import HelpDialog from "$ui/shared/help-dialog.svelte";
  import Panel from "$ui/shared/panel.svelte";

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
  interface Method {
    value: GatheringMode | VotingPresentation;
    label: string;
    description: string;
    icon: string;
  }
  let {
    kind,
    selected,
    dir,
  }: { dir: "ltr" | "rtl" } & (
    | { kind: "gathering"; selected: GatheringMode | undefined }
    | { kind: "polis"; selected: VotingPresentation | undefined }
  ) = $props();

  const title = $derived(
    kind === "gathering"
      ? m.project_workspace_activity_type()
      : m.published_mapping_presentation(),
  );
  const methods = $derived<readonly Method[]>(
    kind === "gathering"
      ? [
          {
            value: "new",
            label: m.project_detail_gathering(),
            description: m.project_detail_gathering_description(),
            icon: "icon-[lucide--file-input]",
          },
          {
            value: "amend",
            label: m.gather_amend(),
            description: m.gather_amend_help(),
            icon: "icon-[lucide--square-pen]",
          },
        ]
      : [
          {
            value: "list",
            label: m.published_mapping_list(),
            description: m.published_mapping_list_help(),
            icon: "icon-[lucide--rows-3]",
          },
          {
            value: "one_at_a_time",
            label: m.published_mapping_one_at_a_time(),
            description: m.published_mapping_one_at_a_time_help(),
            icon: "icon-[lucide--rows-2]",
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
  let exampleTitle = $derived(open ? m.demo_trees() : "");
</script>

<Panel appearance="activity" {title}>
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
            {#snippet icon()}<span class={[method.icon, "size-5"]}
              ></span>{/snippet}
            {#if method.value === "new"}
              <div class="grid gap-4">
                <Field
                  label={m.authoring_title()}
                  bind:value={exampleTitle}
                  inputProps={{ maxlength: gatheringAnswerLimits.short }}
                />
                <div class="rounded-lg bg-sky-white p-3">
                  <h4 class="mb-2 font-semibold"
                    >{m.authoring_response_preview()}</h4
                  >
                  <GatheringAnswerList
                    fields={exampleTitle.trim()
                      ? [
                          {
                            fieldId: "title",
                            label: m.authoring_title(),
                            value: exampleTitle,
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

  <!-- Neither mode can be changed by a draft save. Compare the formats
       without presenting controls that would silently lose a selection. -->
  <ul
    class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-3"
  >
    {#each methods as method (method.value)}
      <li
        class={[
          `
            grid min-w-0 content-start gap-2 rounded-xl border bg-sky-white
            p-3.5 wrap-anywhere shadow-sm
            md:gap-4 md:p-6
          `,
          selected === method.value
            ? "border-ink-light ring-1 ring-ink-light"
            : "border-sky-lighter",
        ]}
      >
        <h3 class="flex items-center gap-2 font-medium text-ink-dark">
          <span
            class={[method.icon, "size-5 shrink-0 text-ink-light"]}
            aria-hidden="true"
          ></span>
          {method.label}
          {#if selected === method.value}
            <span class="sr-only">{m.authoring_selected_in_setup()}</span>
          {/if}
        </h3>
        <p
          class="
            text-sm text-ink-light
            md:text-base/6
          ">{method.description}</p
        >
      </li>
    {/each}
  </ul>
</Panel>
