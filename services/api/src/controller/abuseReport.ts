import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as dto from "@/shared/types/abuse-report.js";
import { Dto } from "@/shared/types/dto.js";
import {
    legacyReport,
    myReports,
    readReportOutcome,
    submitReport,
} from "@/service/abuseReport/submission.js";
import {
    readReviews,
    reviewDecision,
} from "@/service/abuseReport/facilitatorReview.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";

interface AbuseReportOptions {
    db: PostgresJsDatabase;
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
    mediaOrigin: string;
    baseImageServiceUrl: string;
}

export const abuseReportRoutes: FastifyPluginCallbackZod<AbuseReportOptions> = (
    api,
    { db, auth, mediaOrigin, baseImageServiceUrl },
    done,
) => {
    const local = "/conversation/management/moderation/reports";
    const viewer = async (request: FastifyRequest) => ({
        db,
        userId: await auth.requireAuthenticatedUserId(request),
    });
    const presentation = (request: FastifyRequest) => ({
        displayLanguage: getRequestDisplayLanguage(request),
        mediaOrigin,
        baseImageServiceUrl,
    });
    api.post(
        "/abuse-report/submit",
        {
            schema: {
                body: dto.submitAbuseReport,
                response: { 200: dto.reportReceipt },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await submitReport({
                ...(await viewer(request)),
                request: request.body,
                presentation: presentation(request),
            });
        },
    );
    api.post(
        "/abuse-report/outcome",
        {
            schema: {
                body: dto.reportReference,
                response: { 200: dto.reportOutcome },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await readReportOutcome({
                ...(await viewer(request)),
                slugId: request.body.reportSlugId,
            });
        },
    );
    api.post(
        "/abuse-report/mine",
        {
            schema: {
                body: dto.myReportsRequest,
                response: { 200: dto.myReports },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await myReports({
                ...(await viewer(request)),
                ...request.body,
            });
        },
    );
    api.post(
        "/abuse-report/read",
        {
            schema: {
                body: dto.reportReference,
                response: { 200: dto.reportReceipt },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const result = (
                await myReports({
                    ...(await viewer(request)),
                    slugId: request.body.reportSlugId,
                })
            ).reports.at(0);
            if (!result) throw api.httpErrors.notFound();
            return result;
        },
    );
    api.post(
        local,
        {
            schema: {
                body: dto.reviewTarget,
                response: { 200: dto.reviewDetails },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await readReviews({
                ...(await viewer(request)),
                target: request.body,
            });
        },
    );
    api.post(
        `${local}/dismiss`,
        {
            schema: {
                body: dto.dismissReports,
                response: { 200: dto.reviewOutcome },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await reviewDecision({
                ...(await viewer(request)),
                target: request.body,
            });
        },
    );
    api.post(
        `${local}/outcome`,
        {
            schema: {
                body: dto.reviewReference,
                response: { 200: dto.reviewOutcome },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await reviewDecision({
                ...(await viewer(request)),
                target: request.body,
            });
        },
    );
    for (const { kind, body } of [
        { kind: "opinion", body: Dto.createOpinionReportRequest },
        { kind: "conversation", body: Dto.createConversationReportRequest },
    ]) {
        api.post(
            `/report/${kind}/create`,
            { schema: { body } },
            async (request) => {
                await legacyReport({
                    ...(await viewer(request)),
                    body: request.body,
                    presentation: presentation(request),
                });
            },
        );
    }
    done();
};
