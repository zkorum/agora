# Activity export worker

Generates XLSX and Parquet exports from activity report checkpoints and
uploads them to S3.

Run `make dev-export-worker` from the repository root with the writer
`CONNECTION_STRING`, a private writable `TMPDIR`, and the
[API’s export bucket and region](../api/STORAGE.md#conversation-exports).
Optionally set `CONNECTION_STRING_READ` to a physical replica of the writer.

From `services/export-worker`, run `uv run --frozen pytest`. Set
`EXPORT_TEST_DATABASE_URL` to a disposable PostgreSQL database to include
database tests.

See [database upgrades](../api/database/flyway/README.md) and
[building and pushing images](../../README.md#building-worker-images).

## License

[AGPL-3.0-only](COPYING).
