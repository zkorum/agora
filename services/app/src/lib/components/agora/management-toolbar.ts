import { createContext, type Snippet } from "svelte";
import { SvelteSet } from "svelte/reactivity";

export interface ActivityLifecycleAction {
  status: "open" | "closed" | "unknown";
  busy: boolean;
  changeLifecycle: () => void;
}

export interface ActivityShare extends ActivityLifecycleAction {
  conversationSlugId: string;
  publicSlug?: string;
  title: string;
}

interface Controls {
  projectSlugId?: () => string | undefined;
  projectTitle?: (projectSlugId: string) => string | undefined;
  activityShare?: () => ActivityShare;
  activityTabs?: () => Snippet | undefined;
  actions?: Snippet;
  edits?: Snippet;
  dirty?: () => boolean;
  details?: Snippet;
  analysis?: Snippet;
}

function createToolbar(settingsHref: () => string | undefined) {
  const registrations = new SvelteSet<Controls>();
  return {
    register(controls: Controls) {
      return () => {
        registrations.add(controls);
        return () => {
          registrations.delete(controls);
        };
      };
    },
    get projectSlugId() {
      for (const controls of registrations) {
        const id = controls.projectSlugId?.();
        if (id) return id;
      }
    },
    projectTitle(projectSlugId: string) {
      for (const controls of registrations) {
        const title = controls.projectTitle?.(projectSlugId);
        if (title) return title;
      }
    },
    get activityShare() {
      return [...registrations]
        .find((entry) => entry.activityShare)
        ?.activityShare?.();
    },
    get activityTabs() {
      for (const controls of registrations) {
        const tabs = controls.activityTabs?.();
        if (tabs) return tabs;
      }
    },
    get actions() {
      const project = [...registrations].find((entry) => entry.actions);
      return project?.dirty?.() ? project.edits : project?.actions;
    },
    get settingsHref() {
      return settingsHref();
    },
    get details() {
      return [...registrations].find((entry) => entry.details)?.details;
    },
    get analysis() {
      return [...registrations].find((entry) => entry.analysis)?.analysis;
    },
  };
}

export const [getManagementToolbar, setManagementToolbar] =
  createContext<ReturnType<typeof createToolbar>>();

export function provideManagementToolbar(
  settingsHref: () => string | undefined,
) {
  const toolbar = createToolbar(settingsHref);
  setManagementToolbar(toolbar);
  return toolbar;
}
