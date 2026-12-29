import * as m from "#lib/paraglide/messages.js";

export function projectRoleOptions() {
  return {
    label: m.collection_my_role(),
    items: [
      { value: "all", label: m.org_all_roles() },
      { value: "managing", label: m.project_list_managing() },
      { value: "moderating", label: m.project_list_moderating() },
    ],
  } as const;
}

export function projectVisibilityOptions() {
  return {
    label: m.collection_visibility(),
    items: [
      { value: "all", label: m.collection_all_visibility() },
      { value: "listed", label: m.project_workspace_published() },
      { value: "unlisted", label: m.collection_unlisted() },
    ],
  } as const;
}
