import type { RouteLocationAsRelative } from "vue-router";
import type { RouteNamedMap } from "vue-router/auto-routes";

export interface SettingsNavigationItem {
  type: "navigation";
  label: string;
  to: keyof RouteNamedMap | RouteLocationAsRelative;
  style?: "none" | "warning" | "negative" | "security";
  value?: string;
  valueStyle?: "default" | "gradient";
  key?: string;
}

export interface SettingsActionItem {
  type: "action";
  label: string;
  action: () => void;
  style?: "none" | "warning" | "negative" | "security";
  value?: string;
  valueStyle?: "default" | "gradient";
  key?: string;
}

export type SettingsInterface = SettingsNavigationItem | SettingsActionItem;
