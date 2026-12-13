import { defineConfig } from "vitest/config";

export default defineConfig({
    resolve: {
        tsconfigPaths: true,
    },
    test: {
        globals: true,
        environment: "node",
        exclude: [
            ".local/**",
            "dist/**",
            "node_modules/**",
            "scripts/*.test.mjs",
            "eslint/*.test.mjs",
        ],
    },
});
