import type { StorybookConfig } from "@storybook/sveltekit";

const config: StorybookConfig = {
  stories: ["../stories/**/*.stories.svelte"],
  addons: [
    {
      name: "@storybook/addon-mcp",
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
