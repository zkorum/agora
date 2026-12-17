import type { BrowserOptions, NodeOptions } from "@sentry/sveltekit";
import type { NavigationEvent } from "@sveltejs/kit";

export type ErrorRoute = Pick<NavigationEvent, "route">;

// Inline script frames can be the document URL itself. Keep only build files
// and their matching source maps, never arbitrary page or download addresses.
function buildFile(filename: string | undefined) {
  const file = filename?.split(/[?#]/, 1)[0];
  if (
    file &&
    /^(?:https:\/\/[\w.-]+\/_app\/immutable\/|app:\/\/\/)[\w./()[\]+-]+\.m?js$/.test(
      file,
    )
  )
    return file;
  return undefined;
}

export const sentryOptions = {
  dsn: "https://763fc22c86934ac6b99980f7624eb9fb@o4510068006780928.ingest.de.sentry.io/4510772432994384",
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false },
    databaseQueryData: false,
    graphQL: { document: false, variables: false },
    queues: false,
    stackFrameVariables: false,
    frameContextLines: 0,
  },
  attachStacktrace: false,
  // Streamed spans and breadcrumbs carry URLs independently of beforeSend.
  tracePropagationTargets: [],
  maxBreadcrumbs: 0,
  beforeSend(event) {
    // Project rather than redact: a capability can also occur in messages,
    // nested error causes, contexts or the envelope's sampling metadata.
    const route = event.tags?.kitRoute;
    return {
      type: undefined,
      event_id: event.event_id,
      timestamp: event.timestamp,
      level: event.level,
      platform: event.platform,
      release: event.release,
      environment: event.environment,
      transaction: typeof route === "string" ? route : undefined,
      exception: {
        values: event.exception?.values?.map(({ type, stacktrace }) => ({
          type:
            type &&
            /^(?:Type|Range|Reference|Syntax|URI|Eval|Aggregate)?Error$/.test(
              type,
            )
              ? type
              : "Error",
          value: "Unexpected application error",
          stacktrace: {
            frames: stacktrace?.frames?.flatMap((frame) => {
              const filename = buildFile(frame.filename);
              return filename
                ? [
                    {
                      filename,
                      lineno: frame.lineno,
                      colno: frame.colno,
                      in_app: frame.in_app,
                    },
                  ]
                : [];
            }),
          },
        })),
      },
      debug_meta: {
        images: event.debug_meta?.images?.flatMap((image) => {
          const file = buildFile(image.code_file);
          return file && image.type === "sourcemap"
            ? [{ ...image, code_file: file }]
            : [];
        }),
      },
    };
  },
} satisfies BrowserOptions & NodeOptions;
