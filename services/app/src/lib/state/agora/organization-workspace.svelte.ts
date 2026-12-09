import { createContext, getAbortSignal } from "svelte";

import { workspaceMockLoaders } from "#lib/api/agora/load-projects-mock.js";
import type { OrganizationWorkspace } from "#lib/api/agora/organization-workspace.js";
import type {
  previewAccount,
  PreviewProfile,
} from "#lib/api/agora/preview-account.js";

const [getOrganizationWorkspace, setOrganizationWorkspace] =
  createContext<() => OrganizationWorkspace | undefined>();
export { getOrganizationWorkspace };

export function provideOrganizationWorkspace(
  readOwner: () => typeof previewAccount,
) {
  let loaded = $state.raw<{
    owner: NonNullable<typeof previewAccount>;
    workspace: OrganizationWorkspace;
    profile: PreviewProfile;
  }>();
  const owner = $derived(readOwner());
  function loadOrganizations() {
    const accountScope = owner;
    if (!workspaceMockLoaders || !accountScope) return;
    const lifetime = getAbortSignal();
    const retired = () => lifetime.aborted;
    const loadModule = workspaceMockLoaders.organizations;
    const loadProfile = workspaceMockLoaders.profile;
    async function initialize(owner: NonNullable<typeof previewAccount>) {
      try {
        const [{ createOrganizationWorkspace }, { createPreviewProfile }] =
          await Promise.all([loadModule(), loadProfile()]);
        if (retired()) return;
        const profile = createPreviewProfile({
          userId: owner.userId,
          username: owner.username,
          email: owner.email,
          usernameInUse: (value) => workspace.usernameInUse(value),
        });
        const workspace = createOrganizationWorkspace(() => profile.username);
        loaded = { owner, workspace, profile };
      } catch {
        // Never treat a missing mock chunk as membership.
        if (!retired()) loaded = undefined;
      }
    }
    void initialize(accountScope);
    return () => {
      loaded?.workspace.dispose();
      loaded = undefined;
    };
  }
  $effect(loadOrganizations);
  const read = () => (loaded?.owner === owner ? loaded : undefined);
  setOrganizationWorkspace(() => read()?.workspace);
  return read;
}
