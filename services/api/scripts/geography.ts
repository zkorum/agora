import { z } from "zod";
import { prepareArchive } from "./geography/archive.js";
import { GeographyImportError } from "./geography/pressure.js";

async function main() {
    const action = z
        .enum(["prepare", "check", "import", "preview", "status"])
        .parse(process.argv[2]);
    if (action === "prepare")
        process.stdout.write("Downloading geographic directory\n");
    const archive =
        action === "status"
            ? undefined
            : await prepareArchive({
                  edition: z
                      .hash("sha256")
                      .parse(process.env.GEOGRAPHY_EDITION),
                  download: action === "prepare",
              });
    if (archive)
        process.stdout.write(
            `${archive.edition} ${String(archive.areaCount)} areas verified\n`,
        );
    if (action === "prepare" || action === "check") return;
    const connectionString = process.env.CONNECTION_STRING;
    if (!connectionString)
        throw new Error("Set CONNECTION_STRING to the PostgreSQL writer");
    const { runDatabaseCommand } = await import("./geography/database.js");
    try {
        await runDatabaseCommand({
            connectionString,
            archive,
            previewOnly: action === "preview",
        });
    } catch (error) {
        if (error instanceof GeographyImportError) {
            process.stderr.write(`${error.message}\n`);
            process.exitCode = 1;
            return;
        }
        const failure = z.object({
            code: z.string().regex(/^[A-Z0-9_]{3,30}$/),
        });
        const reason = failure.safeParse(
            error instanceof Error ? (error.cause ?? error) : error,
        );
        const code = reason.success ? ` (${reason.data.code})` : "";
        process.stderr.write(
            `Geography ${action} failed${code}. Check the writer connection, migrations and edition status before retrying.\n`,
        );
        process.exitCode = 1;
    }
}

await main();
