import { describe, expect, it } from "vitest";
import { Dto } from "@/shared/types/dto.js";

describe("No Project organization Email Updates DTO", () => {
    it("never interprets an omitted contact as a delete or a toggle as a contact replacement", () => {
        expect(
            Dto.updateAdminNoProjectEmailUpdatesRequest.safeParse({
                organizationSlug: "test-org",
                defaultEnabled: false,
            }).success,
        ).toBe(false);
        expect(
            Dto.updateAdminNoProjectEmailUpdatesRequest.safeParse({
                organizationSlug: "test-org",
                action: "set_default",
                defaultEnabled: true,
                contact: { name: "Test team", email: "team@example.com" },
            }).success,
        ).toBe(false);
    });

    it("accepts an email without a name or default change", () => {
        expect(
            Dto.updateAdminNoProjectEmailUpdatesRequest.parse({
                organizationSlug: "test-org",
                action: "save_contact",
                contact: { email: "team@example.com" },
            }),
        ).toEqual({
            organizationSlug: "test-org",
            action: "save_contact",
            contact: { email: "team@example.com" },
        });
    });
});
