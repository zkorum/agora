import type { Client } from "./generated/client/index.js";
import type { PostApiV1ReportOpinionCreateData } from "./generated/types.gen.js";

type Body = PostApiV1ReportOpinionCreateData["body"];
export type OpinionReportDetails = Omit<Body, "opinionSlugId">;

/** Only an API-backed opinion and a registered, signed-in device qualify
 * for a real report. Never infer a server slug from a demo card's ID. */
export type OpinionReportTarget =
  { kind: "demo" } | { kind: "api"; client: Client; opinionSlugId: string };

export async function submitOpinionReport({
  target,
  details,
  signal,
}: {
  target: OpinionReportTarget;
  details: OpinionReportDetails;
  signal: AbortSignal;
}) {
  if (target.kind === "api") {
    const { postApiV1ReportOpinionCreate } =
      await import("./generated/sdk.gen.js");
    await postApiV1ReportOpinionCreate({
      client: target.client,
      body: { ...details, opinionSlugId: target.opinionSlugId },
      signal,
      throwOnError: true,
    });
  }
}
