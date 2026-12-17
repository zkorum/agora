import { writeFile, rm, readFile, readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { basename } from "node:path";
import { execPath } from "node:process";

const development = [
    "localDelivery",
    "service/simulatedSeedSuggestion",
    "service/conversationEmailUpdateDevFixtures",
    "service/conversationEmailUpdateSnsSimulator",
    "gathering-to-polis-worker/simulator",
];
for (const name of development) {
    await rm(`dist/${name}.js`);
    await rm(`dist/${name}.js.map`);
}
// Keep the compiled module and its matching source map together.
await rm("dist/runtimeProviders.js.map");
await writeFile(
    "dist/runtimeProviders.js",
    'export * from "./releaseProviders.js";\n',
);
for (const path of await readdir("dist", { recursive: true })) {
    if (path.includes("captureOrganizationInvitation"))
        throw new Error("Invitation capture shipped in release");
    if (!path.endsWith(".js")) continue;
    const source = await readFile(`dist/${path}`, "utf8");
    if (
        development.some((name) => source.includes(`/${basename(name)}.js`)) ||
        /simulate:not-confident|Simulated suggestion |Simulated language detection outage|function createSimulatedProvider\(/.test(
            source,
        )
    ) {
        throw new Error(`Unexpected development implementation in ${path}`);
    }
}
for (const extra of [
    {},
    { NODE_ENV: "development" },
    { NODE_ENV: "staging" },
    { AGORA_DEV_MODE: "true" },
    { AGORA_SIMULATION_ID: "example" },
    { AGORA_SIMULATION_DETECTION: "success" },
    { TEST_CODE: "0" },
    { SPECIALLY_AUTHORIZED_EMAILS: "synthetic@example.org" },
    { SPECIALLY_AUTHORIZED_PHONES: "+12025550123" },
    { AGORA_OTP_INBOX: "inbox" },
    { GATHERING_TO_POLIS_PROVIDER: "simulated" },
    { MANAGED_MEDIA_MODE: "simulated" },
    { AI_SUGGESTIONS_SOURCE: "simulated" },
    { CONVERSATION_EMAIL_UPDATE_SNS_SIMULATOR_ENABLED: "true" },
    { ORGANIZATION_INVITATION_EMAIL_MODE: "mock" },
]) {
    const result = spawnSync(execPath, ["dist/runtimeProviders.js"], {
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
                  .includes("Release API requires production configuration")
    ) {
        throw new Error("Release provider guard verification failed");
    }
}
