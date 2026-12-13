import postgres from "postgres";
import { GenericContainer, type StartedTestContainer } from "testcontainers";

export function createTestPostgres(database = "agora_test") {
    let container: StartedTestContainer | undefined;
    let client: postgres.Sql | undefined;

    async function start(
        options: { max?: number; onnotice?: () => void } = {},
    ) {
        container = await new GenericContainer("postgres:16-alpine")
            .withEnvironment({
                POSTGRES_USER: "postgres",
                POSTGRES_PASSWORD: "postgres",
                POSTGRES_DB: database,
            })
            .withExposedPorts(5432)
            .start();
        const connection = {
            host: container.getHost(),
            port: container.getMappedPort(5432),
            user: "postgres",
            password: "postgres",
            database,
        };
        client = postgres({ ...connection, ...options });
        return { client, connection };
    }

    async function stop() {
        try {
            await client?.end({ timeout: 5 });
        } finally {
            await container?.stop();
        }
    }

    return { start, stop };
}
