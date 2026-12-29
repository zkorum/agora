import "./preview.css";

import type { Preview } from "@storybook/sveltekit";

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
