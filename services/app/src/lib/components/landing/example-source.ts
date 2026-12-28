export type ExampleSource =
  { projectAddress: string } | { conversationSlugId: string };

export const bloquonsTout = { conversationSlugId: "rZGrIg" };

export function caseStudySource(slug: string): ExampleSource | undefined {
  switch (slug) {
    case "bloquonstout":
      return bloquonsTout;
    case "prototyping-the-future-with-agora":
      return { conversationSlugId: "rjB5Rio" };
    case "devcon-exam-leak-challenge":
      return { conversationSlugId: "Z-n7k2Q" };
  }
}
