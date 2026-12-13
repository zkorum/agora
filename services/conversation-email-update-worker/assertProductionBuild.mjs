import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const serviceDirectory = import.meta.dirname;
const outputDirectory = resolve(serviceDirectory, "dist");

async function listFiles(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    const files = await Promise.all(
        entries.map(async (entry) => {
            const path = resolve(directory, entry.name);
            return entry.isDirectory() ? await listFiles(path) : [path];
        }),
    );
    return files.flat();
}

const provider = resolve(outputDirectory, "simulatedProvider.js");
await rm(`${provider}.map`, { force: true });
await writeFile(provider, 'export * from "./releaseProvider.js";\n');
const files = await listFiles(outputDirectory);
for (const extra of [
    {},
    { NODE_ENV: "development" },
    { AGORA_DEV_MODE: "true" },
    { CONVERSATION_EMAIL_UPDATE_PROVIDER: "simulated" },
    { CONVERSATION_EMAIL_UPDATE_SIMULATOR_ENABLED: "true" },
    { CONVERSATION_EMAIL_UPDATE_SIMULATOR_MODE: "success" },
]) {
    const result = spawnSync(process.execPath, [provider], {
        env: {
            NODE_ENV: "production",
            DOTENV_CONFIG_PATH: "/dev/null",
            ...extra,
        },
    });
    if (
        Object.keys(extra).length === 0
            ? result.status !== 0
            : result.status === 0 ||
              !result.stderr
                  .toString()
                  .includes(
                      "Release email worker requires production configuration",
                  )
    )
        throw new Error("Release email worker guard verification failed");
}
const emailEntry = resolve(outputDirectory, "generated/email/render.js");
if (!files.includes(emailEntry)) {
    throw new Error("Production build is missing the compiled email renderer");
}
const emailSource = await readFile(emailEntry, "utf8");
if (/from\s+["'][^"']+\.vue["']/u.test(emailSource)) {
    throw new Error(
        "Production email renderer contains an unresolved Vue component import",
    );
}
const forbiddenOutput = files.find((file) =>
    relative(outputDirectory, file).split(/[\\/]/u).includes("devExercise"),
);
if (forbiddenOutput !== undefined) {
    throw new Error(
        `Production build contains development exercise output: ${relative(outputDirectory, forbiddenOutput)}`,
    );
}

for (const file of files.filter((file) => /\.(js|map)$/.test(file))) {
    const contents = await readFile(file, "utf8");
    if (
        /devExercise|SimulatedThrottling|Simulated ambiguous SES outcome/.test(
            contents,
        )
    ) {
        throw new Error(
            `Development email implementation in release: ${relative(outputDirectory, file)}`,
        );
    }
}
