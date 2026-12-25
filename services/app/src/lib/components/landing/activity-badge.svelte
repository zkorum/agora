<script lang="ts">
  import { landingCopy } from "./landing-copy.js";

  interface Props {
    mode: "gathering" | "mapping" | "prioritizing";
  }

  const { mode }: Props = $props();

  const activities = {
    gathering: {
      label: () => landingCopy.landing_gathering_mode,
      icon: "icon-[lucide--clipboard-list]",
      color: "bg-yellow-base",
    },
    mapping: {
      label: () => landingCopy.landing_mapping_mode,
      icon: "icon-[lucide--messages-square]",
      color: "bg-primary-base",
    },
    prioritizing: {
      label: () => landingCopy.landing_prioritizing_mode,
      icon: "icon-[lucide--vote]",
      color: "bg-[#37bca1]",
    },
  };

  const activity = $derived(activities[mode]);
</script>

<span
  class="inline-flex items-center gap-2 rounded-lg bg-sky-lighter/60 p-0.5 pe-2 text-sm font-medium"
>
  <span
    class="{activity.color} grid size-[26px] place-items-center rounded-md text-sky-white"
    aria-hidden="true"
  >
    <span class="{activity.icon} size-4"></span>
  </span>
  {activity.label()}
</span>
