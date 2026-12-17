import type { AuthoringContent } from "./conversation-authoring.js";
import type {
  ItemPlan,
  PolicyEdit,
  UndoItem,
} from "./published-prioritization-review.js";

export interface PublishedSetupEditor<Setup> {
  setup: Setup;
  userId: string;
  readFresh: () => Promise<Setup | undefined>;
}

export interface PublishedDetailsEditor {
  previewContent(): { title: string; description: string } | undefined;
}

export interface PrioritizationItemEditor {
  proposal(): {
    plan: ItemPlan;
    policy?: PolicyEdit;
    undo: (target: UndoItem) => void;
  };
  editing(): boolean;
  discardPreview(): void;
  previewParticipation(): {
    statements: AuthoringContent["statements"];
    allowParticipantStatements: boolean;
  };
}
