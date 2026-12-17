import { envSchema } from "src/utils/processEnv";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("deletion review links", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ["true", "http://127.0.0.1:8084", "http://localhost:5173"],
    [
      "true",
      "https://staging.agoracitizen.app",
      "https://staging.agoracitizen.network",
    ],
    ["false", "https://agoracitizen.app", "https://www.agoracitizen.network"],
  ])(
    "uses management indexes for the deployment serving %s / %s",
    async (staging, api, origin) => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("VITE_STAGING", staging);
      vi.stubEnv("VITE_API_BASE_URL", api);
      vi.stubEnv("VITE_MANAGEMENT_ORIGIN", undefined);
      vi.resetModules();
      const { deletionReviewLink, deletionReviewUrl } =
        await import("./deletionReviewUrl");
      expect(deletionReviewLink({ language: "en", target: "project" })).toEqual(
        {
          href: `${origin}/manage`,
          target: "_blank",
          rel: "noopener noreferrer",
        }
      );
      expect(
        deletionReviewLink({ language: "zh-Hant", target: "organization" }).href
      ).toBe(`${origin}/zh-hant/organizations`);
      expect(
        deletionReviewUrl({
          language: "fr",
          target: { conversationSlugId: "../other" },
        })
      ).toBe(`${origin}/fr/manage`);
    }
  );

  it.each([
    "javascript:alert(1)",
    "http://insecure.example",
    "https://user:secret@manage.example",
    "https://manage.example/path",
    "https://manage.example?next=elsewhere",
    "//manage.example",
  ])("rejects an unsafe management origin: %s", (value) => {
    expect(
      envSchema.shape.VITE_MANAGEMENT_ORIGIN.safeParse(value).success
    ).toBe(false);
  });
});
