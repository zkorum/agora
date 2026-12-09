<script lang="ts">
  import { tick } from "svelte";

  import type {
    Organization,
    OrganizationWorkspace,
  } from "#lib/api/agora/organization-workspace.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import {
    organizationImageMaxBytes,
    organizationImageTypes,
    organizationProfileSchema,
  } from "$logic/agora/organization-profile.js";
  import { getEditorRegistration } from "$state/agora/editor-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import ImagePicker from "$ui/shared/image-picker.svelte";
  import Panel from "$ui/shared/panel.svelte";

  import EditorDecisionDialog from "./editor-decision-dialog.svelte";
  import { membershipHref } from "./organization-links.js";
  import { organizationParentLink } from "./organization-navigation.js";

  let {
    workspace,
    org,
  }: {
    workspace: OrganizationWorkspace;
    org: Organization;
  } = $props();
  let name = $derived(org.name);
  let description = $derived(org.description);
  let logo = $derived(org.logo);
  let cover = $derived(org.cover);
  let logoPending = $state(false);
  let coverPending = $state(false);
  let pickerRevision = $state(0);
  const busy = $derived(logoPending || coverPending);
  const dirty = $derived(
    name !== org.name ||
      description !== org.description ||
      logo !== org.logo ||
      cover !== org.cover,
  );
  const dropArea = $derived({
    label: m.org_drop(),
    requirements: m.org_image_requirements(),
    types: organizationImageTypes,
  });
  const register = getEditorRegistration();
  let continueNavigation = $state.raw<() => void>();
  let failed = $state(false);
  function guard() {
    return register?.({
      needsDecision: () => dirty || busy,
      requestClose(afterClose) {
        continueNavigation = afterClose;
      },
    });
  }
  async function discard() {
    // Unmounting the pickers cancels in-flight decodes and releases object URLs
    // before navigation rechecks the editor guard.
    pickerRevision++;
    ({ name, description, logo, cover } = org);
    const proceed = continueNavigation;
    continueNavigation = undefined;
    await tick();
    proceed?.();
  }
  function save(event: SubmitEvent) {
    event.preventDefault();
    if (
      !busy &&
      workspace.saveProfile({
        organizationSlug: org.organizationSlug,
        name,
        description,
        logo,
        cover,
      })
    ) {
      ({ name, description } = org);
      void organizationParentLink({
        href: membershipHref(org.organizationSlug),
        label: m.org_view(),
        origin: page.state.organizationOrigin,
        replace: (href) => goto(href, { replace: true }),
      }).follow();
    } else failed = true;
  }
</script>

<Panel>
  <form {@attach guard} onsubmit={save} class="grid gap-5">
    <Field
      label={m.org_name()}
      bind:value={name}
      inputProps={{
        required: true,
        maxlength: organizationProfileSchema.shape.name.maxLength ?? undefined,
      }}
    />
    <Field
      label={m.org_description()}
      bind:value={description}
      multiline
      textareaProps={{
        maxlength:
          organizationProfileSchema.shape.description.maxLength ?? undefined,
      }}
    />
    {#key pickerRevision}
      <ImagePicker
        label={m.org_logo()}
        maxBytes={organizationImageMaxBytes}
        {dropArea}
        value={logo}
        onValueChange={(next: File | undefined) => {
          logo = next;
        }}
        onPendingChange={(pending: boolean) => {
          logoPending = pending;
        }}
      />
      <ImagePicker
        label={m.org_cover()}
        maxBytes={organizationImageMaxBytes}
        {dropArea}
        value={cover}
        onValueChange={(next: File | undefined) => {
          cover = next;
        }}
        onPendingChange={(pending: boolean) => {
          coverPending = pending;
        }}
      />
    {/key}
    {#if failed}<p role="alert">{m.authoring_action_failed()}</p>{/if}
    <Button
      class="justify-self-start"
      variant="solid"
      type="submit"
      disabled={busy || !dirty || !name.trim()}>{m.org_save_profile()}</Button
    >
  </form>
</Panel>
<EditorDecisionDialog
  mode={continueNavigation ? "discard" : undefined}
  dir={getTextDirection()}
  oncancel={() => {
    continueNavigation = undefined;
  }}
  onresolve={discard}
/>
