import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import {
    Dto,
    type AccessProjectDocumentRequest,
    type AccessProjectDocumentResponse,
} from "@/shared/types/dto.js";
import type { ProjectDocumentAccessAuthorization } from "@/service/projectDocument.js";
import {
    preferredProjectDocumentEncodings,
    type ProjectDocumentEncoding,
} from "@/service/projectDocumentCompression.js";
import type { RequestAuthentication } from "./request.js";

export interface ProjectDocumentAccessOptions {
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
    access: ({
        request,
        authorization,
        acceptedEncodings,
    }: {
        request: AccessProjectDocumentRequest;
        authorization: ProjectDocumentAccessAuthorization;
        acceptedEncodings: readonly ProjectDocumentEncoding[];
    }) => Promise<AccessProjectDocumentResponse>;
}

export const projectDocumentAccessRoutes: FastifyPluginCallbackZod<
    ProjectDocumentAccessOptions
> = (api, { access, auth }, done) => {
    api.route({
        method: "POST",
        url: "/access",
        schema: {
            security: [{ BearerAuth: [] }, {}],
            body: Dto.accessProjectDocumentRequest,
            response: {
                200: Dto.accessProjectDocumentResponse,
            },
        },
        config: {
            rateLimit: {
                max: 60,
                timeWindow: "1 minute",
                // Public participants can share a workshop's NAT address. The
                // file transfer is offloaded to S3; keep this quota for owners.
                allowList: (request) => {
                    const body = Dto.accessProjectDocumentRequest.safeParse(
                        request.body,
                    );
                    return body.success && body.data.audience === "participant";
                },
            },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            const acceptedEncodings = preferredProjectDocumentEncodings(
                request.headers["accept-encoding"],
            );
            return await access({
                request: request.body,
                authorization:
                    request.body.audience === "participant"
                        ? { type: "public" }
                        : {
                              type: "facilitator",
                              userId: await auth.requireAuthenticatedUserId(
                                  request,
                              ),
                          },
                acceptedEncodings,
            });
        },
    });
    done();
};
