/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";

// Record the *attempted* call at its boundary, without wrapping the exception
// (callers rely on SDK instanceof checks) or attaching data to it.
const operation = z.enum([
    "SendEmail",
    "Converse",
    "GetSecretValue",
    "ResolveCredentials",
    "HeadBucket",
    "GetObject",
    "PutObject",
    "DeleteObject",
    "PresignGetObject",
    "VerifySignature",
    "ConfirmSubscription",
    "IngestNotification",
    "Siteverify",
    "CreateVerification",
    "CheckVerification",
    "Connect",
    "CheckEmail",
    "LoadCredentials",
    "DetectLanguage",
    "PollImportEvents",
]);
const dependency = z.enum([
    "ses",
    "bedrock-runtime",
    "secretsmanager",
    "s3",
    "sns",
    "twilio",
    "turnstile",
    "reacher",
    "google-cloud",
    "valkey",
    "postgresql",
]);
const purpose = z.enum([
    "otp",
    "budget_alert",
    "invitation",
    "conversation_update",
    "export",
    "project_document",
    "managed_media",
    "database",
    "google_credentials",
    "seed_suggestion",
    "mapping_generation",
    "queue",
    "cache",
]);
const region = z
    .string()
    .regex(
        /^(?:us(?:-gov)?|ap|af|ca|eu|il|me|mx|sa|cn)-(?:north|south|east|west|central|northeast|northwest|southeast|southwest)-[1-9]$/,
    );
const deniedAction = z.enum([
    "ses:SendEmail",
    "ses:SendRawEmail",
    "sts:AssumeRole",
    "sts:AssumeRoleWithWebIdentity",
    "s3:GetObject",
    "s3:PutObject",
    "s3:DeleteObject",
    "s3:ListBucket",
    "s3:AbortMultipartUpload",
    "secretsmanager:GetSecretValue",
    "kms:Decrypt",
    "kms:GenerateDataKey",
    "bedrock:InvokeModel",
    "bedrock:InvokeModelWithResponseStream",
    "sns:ConfirmSubscription",
]);
const resource = z.enum([
    "identity",
    "configuration-set",
    "role",
    "secret",
    "key",
    "foundation-model",
    "inference-profile",
    "application-inference-profile",
    "bucket",
    "object",
]);
const requestId = z.uuid();
const s3RequestId = z.string().regex(/^[A-Z0-9]{16}$/);
const awsCode = z.enum([
    "AccessDenied",
    "AccessDeniedException",
    "UnauthorizedOperation",
    "CredentialsProviderError",
    "ExpiredToken",
    "ExpiredTokenException",
    "InvalidClientTokenId",
    "UnrecognizedClientException",
    "SignatureDoesNotMatch",
    "InvalidAccessKeyId",
    "InvalidSignatureException",
    "AccountSuspendedException",
    "SendingPausedException",
    "MailFromDomainNotVerifiedException",
    "MessageRejected",
    "ValidationException",
    "BadRequestException",
    "ResourceNotFoundException",
    "NotFoundException",
    "NoSuchBucket",
    "NoSuchKey",
    "PermanentRedirect",
    "ThrottlingException",
    "TooManyRequestsException",
    "LimitExceededException",
    "SlowDown",
    "ModelNotReadyException",
    "ModelTimeoutException",
    "ModelErrorException",
    "InternalServerException",
    "ServiceUnavailableException",
    "RequestTimeout",
]);

const attemptSchema = z.object({
    dependency,
    operation,
    purpose: purpose.optional(),
    region: region.optional(),
    contentMode: z.enum(["raw", "simple"]).optional(),
});
export const diagnosticFields = {
    ...attemptSchema.partial().shape,
    category: z
        .enum([
            "authorization",
            "authentication",
            "configuration",
            "validation",
            "network",
            "timeout",
            "throttling",
            "unavailable",
            "database",
            "internal",
            "rejected",
            "cancelled",
        ])
        .optional(),
    awsCode: awsCode.optional(),
    grpcCode: z.number().int().min(1).max(16).optional(),
    awsRequestId: z.union([requestId, s3RequestId]).optional(),
    sdkAttempts: z.number().int().min(1).max(100).optional(),
    sdkRetryDelayMs: z.number().int().min(0).max(3_600_000).optional(),
    deniedAction: deniedAction.optional(),
    deniedResource: resource.optional(),
    denialReason: z
        .enum([
            "explicit_deny",
            "no_identity_policy_allow",
            "no_resource_policy_allow",
        ])
        .optional(),
    twilioCode: z
        .union([
            z.literal(20003),
            z.literal(20404),
            z.literal(20429),
            z.literal(21211),
            z.literal(21408),
            z.literal(60200),
            z.literal(60202),
            z.literal(60203),
            z.literal(60212),
        ])
        .optional(),
};
type Attempt = z.input<typeof attemptSchema>;
const attempts = new WeakMap<object, Attempt>();

export function identifyFailure({
    error,
    ...context
}: Attempt & { error: unknown }): unknown {
    if (typeof error === "object" && error !== null && !attempts.has(error)) {
        // Never retain invalid environment input, even in the side table.
        const parsed = attemptSchema.safeParse({
            ...context,
            region: region.safeParse(context.region).data,
        });
        if (parsed.success) attempts.set(error, parsed.data);
    }
    return error;
}

export async function dependencyCall<T>({
    run,
    ...context
}: Attempt & { run: () => Promise<T> }): Promise<T> {
    try {
        return await run();
    } catch (error) {
        identifyFailure({ ...context, error });
        throw error;
    }
}

function denial(message: unknown) {
    if (typeof message !== "string") return {};
    // Only extract AWS's explicit denial clause. Never copy principals, ARNs,
    // resource names, or infer permissions from a command or MIME format.
    const clause =
        /is not authorized to perform:?\s+["'`]?([a-z0-9]+:[A-Za-z]+)["'`]?(?=\s|$)/i.exec(
            message.slice(0, 4096),
        );
    if (!clause) return {};
    const action = deniedAction.options.find(
        (item) => item.toLowerCase() === clause[1].toLowerCase(),
    );
    if (!action) return {};
    const tail = message.slice(clause.index + clause[0].length, 4096);
    const arn =
        /^ on resource:?\s+["'`]?arn:aws(?:-us-gov|-cn)?:([a-z0-9-]+):[^:\s]*:\d{0,12}:([^\s"'`]+)/.exec(
            tail,
        );
    const value = arn?.[2];
    const kind =
        arn?.[1] === "s3"
            ? value?.includes("/")
                ? "object"
                : "bucket"
            : value?.split(/[/:]/, 1)[0];
    return {
        deniedAction: action,
        deniedResource: resource.safeParse(kind).data,
        denialReason: tail.includes("with an explicit deny in ")
            ? "explicit_deny"
            : tail.includes("because no identity-based policy allows ")
              ? "no_identity_policy_allow"
              : tail.includes("because no resource-based policy allows ")
                ? "no_resource_policy_allow"
                : undefined,
    } satisfies Partial<{
        [K in keyof typeof diagnosticFields]: z.infer<
            (typeof diagnosticFields)[K]
        >;
    }>;
}

function category(
    code: string,
    status: number | undefined,
): z.infer<typeof diagnosticFields.category> {
    switch (code) {
        case "CredentialsProviderError":
        case "ExpiredToken":
        case "ExpiredTokenException":
        case "InvalidClientTokenId":
        case "InvalidAccessKeyId":
        case "UnrecognizedClientException":
        case "SignatureDoesNotMatch":
        case "InvalidSignatureException":
        case "28P01":
        case "28000":
            return "authentication";
        case "AccessDenied":
        case "AccessDeniedException":
        case "UnauthorizedOperation":
        case "42501":
            return "authorization";
        case "AccountSuspendedException":
        case "SendingPausedException":
        case "MailFromDomainNotVerifiedException":
        case "ResourceNotFoundException":
        case "NoSuchBucket":
        case "PermanentRedirect":
        case "NotFoundException":
        case "ERR_INVALID_URL":
        case "3D000":
        case "42P01":
        case "42703":
        case "EADDRINUSE":
            return "configuration";
        case "ValidationException":
        case "BadRequestException":
        case "ZodError":
        case "FST_ERR_RESPONSE_SERIALIZATION":
            return "validation";
        case "MessageRejected":
        case "NoSuchKey":
            return "rejected";
        case "ThrottlingException":
        case "TooManyRequestsException":
        case "SlowDown":
        case "LimitExceededException":
            return "throttling";
        case "ModelNotReadyException":
        case "ServiceUnavailableException":
        case "InternalServerException":
        case "ModelErrorException":
            return "unavailable";
        case "TimeoutError":
        case "ModelTimeoutException":
        case "RequestTimeout":
        case "ETIMEDOUT":
        case "ECONNABORTED":
        case "CONNECT_TIMEOUT":
            return "timeout";
        case "ECONNREFUSED":
        case "ECONNRESET":
        case "EAI_AGAIN":
        case "ENOTFOUND":
        case "EPIPE":
        case "ERR_NETWORK":
        case "CONNECTION_CLOSED":
        case "CONNECTION_DESTROYED":
        case "CONNECTION_ENDED":
        case "08006":
            return "network";
        case "ERR_CANCELED":
        case "57014":
        case "AbortError":
            return "cancelled";
        case "PostgresError":
        case "DrizzleQueryError":
        case "23505":
        case "23503":
        case "23502":
        case "23514":
        case "40001":
        case "40P01":
        case "53300":
        case "57P01":
            return "database";
    }
    if (status === 401) return "authentication";
    if (status === 403) return "authorization";
    if (status === 429) return "throttling";
    if (status === 408 || status === 504) return "timeout";
    if (status === 400 || status === 422) return "validation";
    if (status === 502 || status === 503) return "unavailable";
    return "internal";
}

// gRPC status is numeric and independent of HTTP and Twilio codes.
const grpcCategories: Partial<
    Record<number, z.infer<typeof diagnosticFields.category>>
> = {
    1: "cancelled",
    3: "validation",
    4: "timeout",
    5: "configuration",
    7: "authorization",
    8: "throttling",
    14: "unavailable",
    16: "authentication",
};

export function diagnostics({
    value,
    ownValue,
    status,
}: {
    value: unknown;
    ownValue: (input: { value: unknown; key: string }) => unknown;
    status: number | undefined;
}) {
    const context =
        typeof value === "object" && value !== null
            ? attempts.get(value)
            : undefined;
    const metadata = ownValue({ value, key: "$metadata" });
    const name = ownValue({ value, key: "name" });
    const code = ownValue({ value, key: "code" });
    const aws =
        metadata !== undefined ||
        context?.dependency === "ses" ||
        context?.dependency === "s3" ||
        context?.dependency === "secretsmanager" ||
        context?.dependency === "bedrock-runtime";
    const sdkCode = aws
        ? (awsCode.safeParse(name).data ??
          awsCode.safeParse(ownValue({ value, key: "Code" })).data)
        : undefined;
    const id = ownValue({ value: metadata, key: "requestId" });
    const grpcCode =
        context?.dependency === "google-cloud"
            ? diagnosticFields.grpcCode.safeParse(code).data
            : undefined;
    const classification =
        (grpcCode === undefined ? undefined : grpcCategories[grpcCode]) ??
        category(
            sdkCode ??
                (typeof code === "string"
                    ? code
                    : typeof name === "string"
                      ? name
                      : ""),
            status,
        );
    return {
        ...context,
        category: classification,
        grpcCode,
        twilioCode:
            context?.dependency === "twilio"
                ? diagnosticFields.twilioCode.safeParse(code).data
                : undefined,
        awsCode: sdkCode,
        awsRequestId:
            requestId.safeParse(id).data ??
            (context?.dependency === "s3"
                ? s3RequestId.safeParse(id).data
                : undefined),
        sdkAttempts: diagnosticFields.sdkAttempts.safeParse(
            ownValue({ value: metadata, key: "attempts" }),
        ).data,
        sdkRetryDelayMs: diagnosticFields.sdkRetryDelayMs.safeParse(
            ownValue({ value: metadata, key: "totalRetryDelay" }),
        ).data,
        ...(sdkCode === "AccessDenied" ||
        sdkCode === "AccessDeniedException" ||
        sdkCode === "UnauthorizedOperation"
            ? denial(ownValue({ value, key: "message" }))
            : {}),
    };
}
