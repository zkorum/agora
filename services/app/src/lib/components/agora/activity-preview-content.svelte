<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import AppShell from "$ui/agora/app-shell.svelte";
  import type { WorkspacePageIdentity } from "$ui/agora/view-types.js";
  import LanguageSelect from "$ui/shared/language-select.svelte";
  import Toaster from "$ui/shared/toaster.svelte";

  import type { ActivityPreviewSession } from "./activity-preview-frame.js";
  import { participantProjectContent } from "./participant-project-presentation.js";
  import ParticipantSetupPreview from "./participant-setup-preview.svelte";
  import { provideWorkspaceTitleObserver } from "./workspace-page-header.js";

  let { input, exit }: ActivityPreviewSession = $props();
  let pane = $state.raw<HTMLElement | null>(null);
  let compactPage = $state.raw<WorkspacePageIdentity>();
  provideWorkspaceTitleObserver({
    getPane: () => pane,
    onChange: (page) => (compactPage = page),
  });
  const projectTitle = $derived(participantProjectContent(input.project).title);
</script>

<svelte:window
  onkeydown={(event: KeyboardEvent) => {
    if (event.key === "Escape" && !event.defaultPrevented && !event.repeat) {
      exit();
    }
  }}
/>

<AppShell
  participant
  dir={input.dir}
  {compactPage}
  bind:contentRef={pane}
  back={{
    href: undefined,
    destination: projectTitle,
    label: `${m.app_nav_back_project()} ${projectTitle}`,
  }}
>
  {#snippet header()}
    <LanguageSelect value={getLocale()} variant="header" />
  {/snippet}
  <ParticipantSetupPreview {...input} />
</AppShell>
<Toaster dir={input.dir} />
