/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
type ParticipationInput = { count: number } & (
    | {
          method: "polis" | "comparisons" | "gathering";
          allowSubmissions: boolean;
      }
    | { method: "qv"; allowSubmissions: false }
);

/** Count usable contributions after merging linked and manual content. */
export function participationIssue(input: ParticipationInput) {
    if (input.allowSubmissions) return;
    switch (input.method) {
        case "polis":
            return input.count < 1 ? "statement" : undefined;
        case "comparisons":
            return input.count < 2 ? "comparison" : undefined;
        case "gathering":
            return input.count < 1 ? "response" : undefined;
        case "qv":
            return input.count < 1 ? "qv" : undefined;
    }
}
