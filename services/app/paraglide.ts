import { paraglideVitePlugin } from "@inlang/paraglide-js";

export function createParaglidePlugin() {
  return paraglideVitePlugin({
    project: "./project.inlang",
    outdir: "./src/lib/paraglide",
    strategy: ["url", "localStorage", "baseLocale"],
    // Playwright imports message functions in Node, outside Vite.
    outputStructure: "message-modules",
  });
}
