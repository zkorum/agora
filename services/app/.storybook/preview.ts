import "./preview.css";

import type { Preview } from "@storybook/svelte-vite";

import { initializeGraphemeSegmentation } from "../src/lib/logic/shared/grapheme-compatibility.js";

const preview: Preview = {
  beforeAll: initializeGraphemeSegmentation,
  parameters: {
    layout: "fullscreen",
    options: {
      storySort: { order: ["Agora", "Shared"] },
    },
  },
};

export default preview;
