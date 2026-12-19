import { resolve } from "node:path";

import { ESLint } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, test } from "vitest";

import { architecture } from "./architecture.js";

const root = resolve(import.meta.dirname, "..");
const syntaxLint = new ESLint({
  cwd: root,
  overrideConfig: [tseslint.configs.disableTypeChecked],
});
const typedLint = new ESLint({ cwd: root });

async function messages({
  file = "src/lib/logic/agora/probe.ts",
  code,
  typed = false,
}: {
  file?: string;
  code: string;
  typed?: boolean;
}) {
  const results = await (typed ? typedLint : syntaxLint).lintText(code, {
    filePath: resolve(root, file),
  });
  const findings = results.flatMap((result) => result.messages);
  expect(findings.filter((finding) => finding.fatal)).toEqual([]);
  expect(
    findings.some((finding) => finding.message.includes("File ignored")),
  ).toBe(false);
  return findings;
}

async function policy({ file, code }: { file?: string; code: string }) {
  const findings = await messages({ file, code });
  return findings.filter((finding) =>
    ["app-policy/", "check-file/", "eslint-comments/"].some((prefix) =>
      finding.ruleId?.startsWith(prefix),
    ),
  );
}

describe("Svelte design system boundaries", () => {
  test("a locally named attachment cannot bypass the shared workspace heading", async () => {
    const findings = await messages({
      file: "src/routes/(agora)/example/+page.svelte",
      code: '<script lang="ts">const observeTitle = () => () => {};</script><h1 {@attach observeTitle()}>Example</h1>',
    });
    expect(
      findings.find((finding) => finding.ruleId === "no-restricted-syntax")
        ?.message,
    ).toContain("WorkspacePageHeading");
  });

  test.each([
    [
      "src/lib/components/agora/probe.svelte",
      '<div class="test">x</div><style>.test { display: flex; }</style>',
      "tailwind",
    ],
    [
      "src/lib/ui/shared/probe.svelte",
      '<span style="color: red">x</span>',
      "tailwind",
    ],
    [
      "stories/shared/probe.svelte",
      '<span style:width={"2rem"}>x</span>',
      "tailwind",
    ],
    [
      "src/lib/components/landing/probe.svelte",
      '<script lang="ts">const hardcoded = 25;</script><span style:--amount={`${hardcoded}%`}>x</span>',
      "tailwind",
    ],
    [
      "src/lib/components/landing/probe.svelte",
      '<script lang="ts">import "./probe.css";</script><span>x</span>',
      "stylesheet",
    ],
    ["stories/shared/probe.ts", 'import { Select } from "bits-ui";', "bits"],
    [
      "src/routes/probe/+page.svelte",
      '<button type="button">Open</button>',
      "control",
    ],
    [
      "src/lib/components/agora/probe.svelte",
      '<div role="tablist"></div>',
      "control",
    ],
    [
      "src/lib/components/agora/probe.svelte",
      '<script lang="ts">const widget = "combobox";</script><div role={widget}></div>',
      "control",
    ],
    [
      "stories/shared/probe.svelte",
      '<script lang="ts">import { Dialog } from "bits-ui";</script><Dialog.Root/>',
      "bits",
    ],
  ])("rejects %s: %s", async (file, code, messageId) => {
    expect(await policy({ file, code })).toContainEqual(
      expect.objectContaining({ messageId }),
    );
  });

  test("accepts a runtime CSS variable consumed by a utility", async () => {
    const code =
      '<script lang="ts">let { percent }: { percent: number } = $props();</script><div style:--amount={`${percent}%`} class="w-(--amount)"></div>';
    expect(
      await policy({ file: "src/lib/ui/shared/probe.svelte", code }),
    ).toEqual([]);
  });

  test("accepts a native form control inside a UI wrapper", async () => {
    expect(
      await policy({
        file: "src/lib/ui/shared/probe.svelte",
        code: '<input type="number" class="w-full" aria-label="Character limit" />',
      }),
    ).toEqual([]);
  });
});

describe("application reads", () => {
  const file = "src/lib/api/probe.ts";
  const shared =
    'import { safeReadRetry as defaults } from "./safe-read-retry.js";';
  const baseQuery = `${shared}
    import { queryOptions as options } from "@tanstack/svelte-query";
    const base = options({ ...defaults, queryKey, queryFn: ctx => read(ctx.signal) });`;

  test.each([
    "fetch('/api/v1/example')",
    "window.fetch('/api/v1/example')",
    "const request = globalThis.fetch; request('/api/v1/example')",
  ])("rejects direct browser requests: %s", async (code) => {
    expect(await policy({ file, code })).toContainEqual(
      expect.objectContaining({ messageId: "fetch" }),
    );
  });

  test("only the analytics event is exempt in the root layout", async () => {
    const findings = await policy({
      file: "src/routes/+layout.svelte",
      code: `<script lang="ts">
        fetch("https://plausible.io/api/event");
        fetch("/api/v1/example");
      </script>`,
    });
    expect(findings).toEqual([
      expect.objectContaining({ line: 3, messageId: "fetch" }),
    ]);
  });

  test.each([
    'const options = { queryKey: ["feed"], queryFn: ({ signal }) => read(signal) };',
    `${shared} const options = { ...defaults, queryKey, queryFn, retry: true };`,
    `${shared} const options = { queryKey, queryFn, ...defaults, retryDelay: 0 };`,
    "const safeReadRetry = { retry: 3 }; const options = { ...safeReadRetry, queryKey, queryFn };",
    `${baseQuery} options({ ...base, retry: true });`,
    `${baseQuery} const extra = { retryDelay: 0 }; cache.query({ ...base, ...extra });`,
    `${baseQuery} const alias = base; cache.query({ ...alias, retry: 3 });`,
    `${shared} const callbacks = { queryFn: ({ signal }) => read(signal) }; const options = { queryKey, ...callbacks };`,
    "const options = { ...factory(), queryKey, queryFn, retry: 5 };",
  ])("rejects missing or overridden retry policy: %s", async (code) => {
    expect(await policy({ file, code })).toContainEqual(
      expect.objectContaining({ messageId: "retry" }),
    );
  });

  test.each([
    "ctx => read(ctx.queryKey)",
    "({ signal: abort, pageParam }) => read(pageParam)",
    "ctx => keys.map(ctx => read(ctx.signal))",
    "({queryKey, ...rest}) => read(queryKey)",
    "({signal, ...rest}) => read(rest)",
    "ctx => { const {queryKey} = ctx; return read(queryKey); }",
    "({signal = undefined}) => read()",
  ])("rejects a query that ignores cancellation: %s", async (callback) => {
    const code = `const options = { queryKey, queryFn: ${callback}, retry: false };`;
    expect(await policy({ file, code })).toContainEqual(
      expect.objectContaining({ messageId: "signal" }),
    );
  });

  test("checks conditional query callbacks in a Svelte script", async () => {
    const findings = await policy({
      file: "src/lib/components/agora/probe.svelte",
      code: `<script lang="ts">const options = { queryKey, queryFn: enabled ? ({ pageParam }) => read(pageParam) : skipToken, retry: false };</script>`,
    });
    expect(findings).toEqual([
      expect.objectContaining({ messageId: "signal" }),
    ]);
  });

  test("checks a shared callback once across local aliases", async () => {
    const findings = await policy({
      file,
      code: `const readPage = ({queryKey}) => load(queryKey);
        const queryFn = readPage;
        const a = {queryKey, queryFn, retry: false};
        const b = {queryKey, queryFn: readPage, retry: false};`,
    });
    expect(findings).toEqual([
      expect.objectContaining({ line: 1, messageId: "signal" }),
    ]);
  });

  test("checks named callbacks behind a conditional query", async () => {
    const findings = await policy({
      file,
      code: `async function page({queryKey}) { return read(queryKey); }
        const options = {queryKey, queryFn: enabled ? page : skipToken, retry: false};`,
    });
    expect(findings).toEqual([
      expect.objectContaining({ line: 1, messageId: "signal" }),
    ]);
  });

  test.each([
    `${shared} const base = { ...defaults } as const; const options = { ...base, queryKey, async queryFn({ signal }) { return await read(signal); } };`,
    'import { skipToken as disabled } from "@tanstack/svelte-query"; const options = { queryKey, queryFn: disabled };',
    'const options = { queryKey, queryFn: ctx => read(ctx.signal), retry: false, networkMode: "always" };',
    `${baseQuery} options({ ...base, staleTime: 0 });`,
    `${baseQuery} options({ retry: true, ...base });`,
    "const widget = { queryFn: () => 'display' };",
    `${shared} const callbacks = {queryFn: ({signal}) => read(signal)}; const options = { queryKey, ...callbacks, ...defaults };`,
    `${shared} const part = {queryKey, queryFn: ({signal}) => read(signal)} as const; const alias = part; const options = {...alias, ...defaults};`,
    'import { defaults } from "./shared-options.js"; const options = {queryKey, queryFn: ctx => read(ctx.signal), ...defaults};',
    'import * as query from "@tanstack/svelte-query"; const options = {queryKey, queryFn: query.skipToken};',
    "const key = 'signal'; const options = { queryKey, queryFn: ctx => read(ctx[key]), retry: false, retryDelay: 0 };",
    "const key = 'signal'; const options = { queryKey, queryFn: ({ [key]: abort }) => read(abort), retry: false };",
    "const options = { queryKey, queryFn: () => 42, retry: false };",
    "const options = { queryKey, queryFn() { return 42; }, retry: false };",
    "const options = { queryKey, queryFn: ctx => read(ctx), retry: false };",
    "function page({queryKey, ...rest}) { return read(rest); } const options = {queryKey, queryFn: page, retry: false};",
    "const options = { queryKey, queryFn: ctx => { const {signal: abort} = ctx; return read(abort); }, retry: false };",
    "const options = { queryKey, queryFn: ({ signal: abort }) => read(abort), retry: false };",
    "const client = createApiClient({ fetch: window.fetch.bind(window) });",
    "function transport(fetch: typeof globalThis.fetch) { return fetch(request); }",
    "const feedback = { retry: () => query.refetch() };",
  ])("accepts %s", async (code) => {
    expect(await policy({ file, code })).toEqual([]);
  });
});

test("the architecture scan separates review prompts from policy errors", async () => {
  const [result] = await architecture.lintText(
    `async function load(ids) {
      for (const id of ids) await read(id);
      await new Promise(resolve => setTimeout(resolve, 500));
      return { queryKey, queryFn: async ({ signal }) => {
          try { return await read(signal); } catch { return { kind: "unavailable" }; }
        },
        refetchInterval: q => q.state.status === "success" ? 1000 : false };
    }`,
    { filePath: "src/lib/api/probe.ts" },
  );
  expect(
    result.messages.map(({ ruleId, severity }) => [ruleId, severity]),
  ).toEqual([
    ["review/serial-calls", 1],
    ["no-restricted-syntax", 1],
    ["app-policy/query-options", 2],
    ["no-restricted-syntax", 1],
  ]);
});

test("the scan leaves ordered work and successful polling alone", async () => {
  const [result] = await architecture.lintText(
    `async function retry() {
      for (let attempt = 0; ; attempt++) {
        try { return await read(); } catch { await delay(attempt); }
      }
    }
    async function load(ids, cursor) {
      do { cursor = await next(cursor); } while (cursor);
      for (const id of ids) { await run(id); break; }
      for (const id of ids) enqueue(async () => await read(id));
      for (const id of await fetchIds()) display(id);
      for (let i = 0; i < ids.length; i += 2) {
        await Promise.allSettled(ids.slice(i, i + 2).map(upload));
      }
      return { queryKey, retry: false, queryFn: ({ signal }) => read(signal),
        refetchInterval: q => q.state.status === "success" ? 1000 : false };
    }`,
    { filePath: "src/lib/api/probe.ts" },
  );
  expect(result.messages).toEqual([]);
});

test("a strided request must send the whole slice to count as a batch", async () => {
  const [result] = await architecture.lintText(
    `async function load(ids) {
      for (let i = 0; i < ids.length; i += 50) {
        const batch = ids.slice(i, i + 50);
        await read({ body: { ids: batch } });
        await read({ body: { id: batch[0] } });
        await Promise.all(ids.slice(0, ids.length).map(read));
      }
    }`,
    { filePath: "src/lib/api/probe.ts" },
  );
  expect(result.messages).toEqual([
    expect.objectContaining({ line: 5, ruleId: "review/serial-calls" }),
    expect.objectContaining({ line: 6, ruleId: "review/serial-calls" }),
  ]);
});

test("server review distinguishes conditional participant reads from ordinary parallel work", async () => {
  const [result] = await architecture.lintText(
    `async function load() {
      await Promise.all([loadPage(), loadProjects()]);
      await Promise.all([loadPage(), embed ? undefined : readParticipantPage(options)]);
      await Promise.all([loadPage(), embed ? undefined : readParticipantPage({ purpose: "metadata" })]);
    }`,
    { filePath: "src/lib/server/probe.ts" },
  );
  expect(result.messages).toEqual([
    expect.objectContaining({ line: 3, severity: 1 }),
  ]);
});

describe("production tooling boundaries", () => {
  test.each([
    'import "@storybook/svelte-vite";',
    'export * from "@storybook/svelte-vite";',
    'export { default } from "vitest";',
    'export async function load() { return await import("vitest"); }',
    "export async function load() { return await import(`@storybook/svelte-vite`); }",
    'const name = "vitest"; export async function load() { return await import(name); }',
    'const name = "svelte-vite"; export async function load() { return await import(`@storybook/${name}`); }',
    'export async function load() { return await import("@story" + "book/svelte-vite"); }',
    'import "playwright";',
    'import "playwright-core";',
    'import "@playwright/test";',
    'import "@testing-library/svelte";',
    'import "eslint-plugin-svelte";',
    'import "@eslint-community/eslint-utils";',
    'import "@eslint-community/eslint-plugin-eslint-comments";',
    'import "@typescript-eslint/utils";',
    'import "typescript";',
    'import "../../../../node_modules/typescript/lib/typescript.js";',
    'import "../../../../node_modules/vitest/dist/index.js";',
    'import "../shared/probe.test.js";',
    'import "../../../../stories/fixture-state.svelte";',
    'import "../../../../.storybook/preview.js";',
    'import "../../../../eslint/app-policy.js";',
    'export const stories = import.meta.glob("/stories/**/*.svelte");',
    'export const tests = import.meta.glob(["/src/**/*.test.ts"], { eager: true });',
  ])("rejects %s", async (code) => {
    expect(await policy({ code })).toContainEqual(
      expect.objectContaining({ messageId: "tooling" }),
    );
  });

  test.each(["js", "ts", "mjs", "mts", "cjs", "cts", "svelte.js", "svelte.ts"])(
    "guards source %s files",
    async (extension) => {
      expect(
        await policy({
          file: `src/probe.${extension}`,
          code: 'import "vitest";',
        }),
      ).toContainEqual(expect.objectContaining({ messageId: "tooling" }));
    },
  );

  test("rejects tooling imported by a relative dependency path", async () => {
    expect(
      await policy({
        file: "src/probe.ts",
        code: 'import "../node_modules/@eslint-community/eslint-utils/index.js";',
      }),
    ).toContainEqual(expect.objectContaining({ messageId: "tooling" }));
  });

  test("guards Svelte scripts", async () => {
    expect(
      await policy({
        file: "src/lib/components/agora/probe.svelte",
        code: '<script lang="ts">import "vitest";</script>',
      }),
    ).toContainEqual(expect.objectContaining({ messageId: "tooling" }));
  });

  test.each([
    ["src/lib/logic/agora/probe.test.ts", 'import "vitest";'],
    [
      "stories/probe.stories.svelte",
      '<script lang="ts">import "@storybook/svelte-vite";</script>',
    ],
    [".storybook/probe.ts", 'import "@storybook/svelte-vite";'],
    ["src/probe.ts", 'import "storybook-helper";'],
    [
      "src/probe.ts",
      'export const posts = import.meta.glob(["/src/lib/posts/**/*.md", "!/src/**/*.test.ts"], { eager: true, query: "?raw" });',
    ],
  ])(
    "permits legitimate tooling scope/package boundary: %s",
    async (file, code) => {
      expect(await policy({ file, code })).toEqual([]);
    },
  );
});

describe("architecture", () => {
  test("allows components to consume ordinary mock data", async () => {
    expect(
      await policy({
        file: "src/lib/components/agora/probe.ts",
        code: 'import "#lib/mock-data.js";',
      }),
    ).toEqual([]);
  });

  test.each([
    [
      "src/lib/components/agora/probe.ts",
      'import "#lib/assets/landing/use-cases/events-conferences.svg";',
      "feature",
    ],
    ["src/lib/components/agora/probe.ts", 'export * from "bits-ui";', "bits"],
    ["src/routes/+page.ts", 'import "bits-ui";', "bits"],
    [
      "src/lib/ui/shared/probe.ts",
      'import { createQuery } from "@tanstack/svelte-query";',
      "query",
    ],
    [
      "src/lib/logic/agora/probe.ts",
      'const query = import("@tanstack/query-core");',
      "query",
    ],
    ["src/probe.ts", 'import "../node_modules/bits-ui/dist/index.js";', "bits"],
    [
      "src/lib/logic/shared/probe.ts",
      "export async function load() { return await import(`bits-ui`); }",
      "bits",
    ],
    [
      "src/lib/components/agora/probe.ts",
      'const name = "bits-ui"; export async function load() { return await import(name); }',
      "bits",
    ],
    [
      "src/lib/ui/shared/probe.ts",
      'import "$components/agora/view-types.js";',
      "layer",
    ],
    [
      "src/lib/logic/shared/probe.ts",
      'import "#lib/ui/shared/view-types.js";',
      "layer",
    ],
    [
      "src/lib/logic/shared/probe.ts",
      'import "../../ui/shared/view-types.js";',
      "layer",
    ],
    ["src/lib/logic/shared/probe.ts", 'import "$app/navigation";', "layer"],
    [
      "src/lib/ui/agora/probe.ts",
      'import "#lib/api/agora/projects.js";',
      "layer",
    ],
    [
      "src/lib/logic/agora/probe.ts",
      'import "#lib/api/agora/projects.js";',
      "layer",
    ],
    [
      "src/lib/api/agora/probe.ts",
      'import "$state/agora/workspace-projects.svelte.js";',
      "layer",
    ],
    [
      "src/lib/api/agora/probe.ts",
      'import "$ui/agora/view-types.js";',
      "layer",
    ],
    [
      "src/lib/components/landing/probe.ts",
      'import "$ui/agora/view-types.js";',
      "feature",
    ],
    [
      "src/lib/ui/shared/probe.ts",
      'import "$logic/agora/qv-allocation.js";',
      "feature",
    ],
    ["src/probe.ts", 'import "../../agora/package.json";', "crossApp"],
    ["src/probe.ts", 'import "../../../external/other/index.js";', "crossApp"],
    ["src/probe.ts", 'import "vue";', "vue"],
    ["src/probe.ts", 'import "quasar";', "vue"],
    ["src/probe.ts", 'import "@vue/runtime-core";', "vue"],
    [
      "src/probe.ts",
      "export async function load() { return await import(`runed/kit`); }",
      "runed",
    ],
  ])(
    "rejects forbidden dependency from %s: %s",
    async (file, code, messageId) => {
      expect(await policy({ file, code })).toContainEqual(
        expect.objectContaining({ messageId }),
      );
    },
  );

  test.each([
    ["src/lib/ui/shared/probe.ts", 'import "bits-ui";'],
    [
      "src/lib/components/agora/probe.ts",
      'import { createQuery } from "@tanstack/svelte-query";',
    ],
    [
      "src/lib/logic/agora/probe.test.ts",
      'import { QueryClient } from "@tanstack/svelte-query";',
    ],
    [
      "src/lib/components/landing/probe.ts",
      'import "#lib/assets/partners/ngi.png?enhanced";',
    ],
    ["src/lib/components/agora/probe.ts", 'import "$ui/shared/view-types.js";'],
    ["src/lib/ui/agora/probe.ts", 'import "$logic/agora/qv-allocation.js";'],
    ["src/lib/state/agora/probe.ts", 'import "#lib/api/agora/projects.js";'],
    [
      "src/lib/api/agora/probe.ts",
      'import "$logic/agora/project-creation.js";',
    ],
    [
      "src/lib/server/landing/probe.ts",
      'import "$logic/landing/resource-types.js";',
    ],
    ["src/routes/+page.server.ts", 'import "$server/landing/resources.ts";'],
    [
      "src/lib/logic/shared/probe.ts",
      'import "../../../../../shared/src/languages.ts";',
    ],
    [
      "src/lib/server/landing/probe.test.ts",
      'import "$components/landing/faq-content.ts";',
    ],
  ])("permits intended dependency from %s: %s", async (file, code) => {
    expect(await policy({ file, code })).toEqual([]);
  });
});

describe("filenames and barrels", () => {
  test.each([
    "probe.spec.ts",
    "probe.spec.js",
    "probe.spec.mts",
    "probe.test.js",
    "probe.test.mts",
  ])("rejects undiscovered test suffix %s", async (name) => {
    expect(
      await policy({ file: `tests/${name}`, code: "export {};" }),
    ).toContainEqual(
      expect.objectContaining({ ruleId: "check-file/filename-blocklist" }),
    );
  });
  test("rejects CamelCase files", async () => {
    expect(
      await policy({ file: "src/ExampleUtility.ts", code: "export {};" }),
    ).toContainEqual(
      expect.objectContaining({
        ruleId: "check-file/filename-naming-convention",
      }),
    );
  });
  test.each([
    "src/routes/+page.server.ts",
    "src/routes/+layout@.svelte",
    "src/app.d.ts",
    "tests/hello.test.ts",
  ])("permits framework/declaration/test names %s", async (file) => {
    expect(
      await policy({
        file,
        code: file.endsWith(".svelte") ? "<p>Hello</p>" : "export {};",
      }),
    ).toEqual([]);
  });
  test.each([
    'export * from "./greeting.js";',
    'export { getGreeting } from "./greeting.js";',
  ])("rejects authored index barrel %s", async (code) => {
    expect(
      await policy({ file: "src/lib/logic/shared/index.ts", code }),
    ).toContainEqual(
      expect.objectContaining({ ruleId: "app-policy/no-barrel-exports" }),
    );
  });
  test.each([
    'export * from "bits-ui";',
    'import { Button } from "bits-ui"; export { Button };',
  ])("checks Svelte module-script barrels too: %s", async (script) => {
    const findings = await policy({
      file: "src/lib/ui/shared/probe.svelte",
      code: `<script module lang="ts">${script}</script>`,
    });
    expect(findings).toContainEqual(
      expect.objectContaining({ ruleId: "app-policy/no-barrel-exports" }),
    );
  });
  test("rejects forwarding an imported default", async () => {
    expect(
      await policy({
        file: "src/lib/ui/shared/public-api.ts",
        code: 'import Button from "./button.svelte"; export default Button;',
      }),
    ).toContainEqual(
      expect.objectContaining({ ruleId: "app-policy/no-barrel-exports" }),
    );
  });
  test("permits an index module that defines its own API", async () => {
    expect(
      await policy({
        file: "src/lib/logic/shared/index.ts",
        code: "export const greeting = 'Hello';",
      }),
    ).toEqual([]);
  });
  test.each([
    'export * from "./greeting.js";',
    'import { getGreeting } from "./greeting.js"; export { getGreeting };',
  ])("rejects renamed library barrels too: %s", async (code) => {
    expect(
      await policy({ file: "src/lib/logic/shared/public-api.ts", code }),
    ).toContainEqual(
      expect.objectContaining({ ruleId: "app-policy/no-barrel-exports" }),
    );
  });
});

describe("type safety and suppression policy", () => {
  test("rejects ordinary casts but preserves const assertions", async () => {
    const rejected = await messages({
      code: "export function parse(value: unknown) { return value as { name: string }; }",
    });
    expect(rejected).toContainEqual(
      expect.objectContaining({
        ruleId: "@typescript-eslint/consistent-type-assertions",
      }),
    );
    const accepted = await messages({
      code: 'export const mode = "preview" as const;',
    });
    expect(accepted).toEqual([]);
  });
  test("a descriptive ts-expect-error does not bypass the policy", async () => {
    expect(
      await messages({
        code: '// @ts-expect-error: this description used to be enough\nexport const count: number = "one";',
      }),
    ).toContainEqual(
      expect.objectContaining({ ruleId: "@typescript-eslint/ban-ts-comment" }),
    );
  });
  test.each(["ts-ignore", "ts-nocheck"])(
    "rejects @%s directives",
    async (directive) => {
      expect(
        await messages({
          code: `// @${directive}\nexport const count: number = "one";`,
        }),
      ).toContainEqual(
        expect.objectContaining({
          ruleId: "@typescript-eslint/ban-ts-comment",
        }),
      );
    },
  );
  test("retains the non-null assertion prohibition", async () => {
    expect(
      await messages({
        code: "export function value(input: string | undefined) { return input!; }",
      }),
    ).toContainEqual(
      expect.objectContaining({
        ruleId: "@typescript-eslint/no-non-null-assertion",
      }),
    );
  });
  test("inline directives neither disable checks nor silently pass", async () => {
    const findings = await messages({
      code: "// eslint-disable-next-line @typescript-eslint/no-explicit-any\nexport type Unsafe = any;",
    });
    expect(findings).toContainEqual(
      expect.objectContaining({ ruleId: "eslint-comments/no-use" }),
    );
    expect(findings).toContainEqual(
      expect.objectContaining({ ruleId: "@typescript-eslint/no-explicit-any" }),
    );
  });
  test.each(["src/hooks.client.test.ts", "tests/home.test.ts"])(
    "rejects floating promises in %s",
    // The first typed lint run builds the full TypeScript project on a cold cache.
    { timeout: 20_000 },
    async (file) => {
      expect(
        await messages({
          file,
          code: "export function start() { Promise.resolve(1); }",
          typed: true,
        }),
      ).toContainEqual(
        expect.objectContaining({
          ruleId: "@typescript-eslint/no-floating-promises",
        }),
      );
    },
  );
  test("rejects platform prototype modifications", async () => {
    expect(
      await messages({
        code: "Array.prototype.at = function() { return undefined; };",
      }),
    ).toContainEqual(expect.objectContaining({ ruleId: "no-extend-native" }));
  });
  test("rejects an unawaited Playwright assertion", async () => {
    expect(
      await messages({
        file: "tests/home.test.ts",
        typed: true,
        code: 'import { expect, type Page } from "@playwright/test"; export function check(page: Page) { expect(page.getByRole("button")).toBeVisible(); }',
      }),
    ).toContainEqual(
      expect.objectContaining({
        ruleId: "@typescript-eslint/no-floating-promises",
      }),
    );
  });
});

describe("Svelte-specific contracts", () => {
  test("accepts Kit 3 guarded browser access and rejects unguarded access", async () => {
    const file = "src/lib/logic/shared/scroll-visibility.svelte.ts";
    expect(
      await messages({
        file,
        code: 'import { browser } from "$app/env"; export const width = browser ? window.innerWidth : 0;',
      }),
    ).toEqual([]);
    expect(
      await messages({ file, code: "export const width = window.innerWidth;" }),
    ).toContainEqual(
      expect.objectContaining({
        ruleId: "svelte/no-top-level-browser-globals",
      }),
    );
  });
  test("does not reject browser access inside lifecycle callbacks", async () => {
    expect(
      await messages({
        file: "src/probe.svelte",
        code: '<script lang="ts">import { onMount } from "svelte"; onMount(() => { window.scrollTo(0, 0); });</script>',
      }),
    ).toEqual([]);
  });
  test("HTML lint directives cannot suppress Svelte checks", async () => {
    const findings = await messages({
      file: "src/probe.svelte",
      code: '<!-- eslint-disable svelte/no-at-html-tags --><script lang="ts">let { content }: { content: string } = $props();</script>{@html content}',
    });
    expect(findings).toContainEqual(
      expect.objectContaining({ ruleId: "svelte/no-at-html-tags" }),
    );
    expect(findings).toContainEqual(
      expect.objectContaining({ ruleId: "app-policy/no-html-lint-directives" }),
    );
  });
  test.each([
    ["src/routes/resources/[slug]/+page.svelte", false],
    ["src/routes/resources/new/+page.svelte", true],
    ["src/lib/ui/shared/probe.svelte", true],
  ])("limits the trusted HTML exception to %s", async (file, rejected) => {
    const findings = await messages({
      file,
      code: '<script lang="ts">let { content }: { content: string } = $props();</script>{@html content}',
    });
    expect(
      findings.some((finding) => finding.ruleId === "svelte/no-at-html-tags"),
    ).toBe(rejected);
  });
});
