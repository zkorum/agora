import type { StorybookConfig } from "@storybook/sveltekit";

const config: StorybookConfig = {
  stories: ["../stories/**/*.stories.svelte"],
  addons: [
    "@storybook/addon-svelte-csf",
    {
      name: "@storybook/addon-mcp",
      // Svelte has no component manifest yet; component-test tooling is out of scope.
      options: { toolsets: { dev: true, docs: false, test: false } },
    },
  ],
  framework: {
    name: "@storybook/sveltekit",
    options: {
      builder: { viteConfigPath: ".storybook/vite.config.ts" },
    },
  },
  core: { disableTelemetry: true },
};

export default config;
