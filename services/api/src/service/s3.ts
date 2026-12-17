import {
    S3Client,
    PutObjectCommand,
    GetObjectCommand,
    HeadBucketCommand,
    DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { config, log } from "@/app.js";
import { dependencyCall } from "@/shared-backend/dependencyDiagnostics.js";

function storagePurpose(bucket: string) {
    const project = bucket === config.PROJECT_DOCUMENTS_AWS_S3_BUCKET_NAME;
    const media = bucket === config.managedMedia?.bucketName;
    const exports = bucket === config.EXPORT_CONVOS_AWS_S3_BUCKET_NAME;
    if ([project, media, exports].filter(Boolean).length !== 1)
        return undefined;
    if (project) return "project_document";
    return media ? "managed_media" : "export";
}

// Initialize S3 client following the same pattern as SecretsManagerClient in index.ts
// Credentials are automatically loaded from IAM role or environment variables
const s3ClientsByRegion = new Map<string, S3Client>();

function getS3Client({ region }: { region: string | undefined }): S3Client {
    const regionKey = region ?? "default";
    const existingClient = s3ClientsByRegion.get(regionKey);
    if (existingClient !== undefined) {
        return existingClient;
    }

    // Workshop storage must stay on loopback even if the SDK ignores endpoint variables.
    const client = new S3Client({
        region,
        ...(config.managedMedia?.mode === "simulated" && {
            endpoint: config.managedMedia.endpoint,
            forcePathStyle: true,
        }),
    });
    s3ClientsByRegion.set(regionKey, client);
    return client;
}

/**
 * Validate S3 bucket access on startup.
 */
export async function validateS3Access({
    bucketName,
    region = config.EXPORT_CONVOS_AWS_S3_REGION,
}: {
    bucketName: string;
    region?: string;
}): Promise<void> {
    await dependencyCall({
        dependency: "s3",
        operation: "HeadBucket",
        region,
        purpose: storagePurpose(bucketName),
        run: () =>
            getS3Client({ region }).send(
                new HeadBucketCommand({ Bucket: bucketName }),
            ),
    });
    log.info({ purpose: storagePurpose(bucketName) }, "S3 bucket verified");
}

/**
 * Upload buffer to S3.
 */
export async function uploadToS3({
    s3Key,
    buffer,
    bucketName,
    contentType,
    checksumSha256,
    contentEncoding,
    abortSignal,
    region = config.EXPORT_CONVOS_AWS_S3_REGION,
}: {
    s3Key: string;
    buffer: Buffer;
    bucketName: string;
    contentType: string;
    checksumSha256?: string;
    contentEncoding?: "gzip" | "br";
    abortSignal?: AbortSignal;
    region?: string;
}): Promise<void> {
    await dependencyCall({
        dependency: "s3",
        operation: "PutObject",
        region,
        purpose: storagePurpose(bucketName),
        run: () =>
            getS3Client({ region }).send(
                new PutObjectCommand({
                    Bucket: bucketName,
                    Key: s3Key,
                    Body: buffer,
                    ContentType: contentType,
                    ContentEncoding: contentEncoding,
                    ChecksumSHA256: checksumSha256,
                }),
                { abortSignal: abortSignal ?? AbortSignal.timeout(60_000) },
            ),
    });
}

/**
 * Download a stored artifact without regenerating its contents.
 */
export async function downloadFromS3({
    s3Key,
    bucketName,
    region = config.EXPORT_CONVOS_AWS_S3_REGION,
}: {
    s3Key: string;
    bucketName: string;
    region?: string;
}): Promise<Buffer> {
    return await dependencyCall({
        dependency: "s3",
        operation: "GetObject",
        region,
        purpose: storagePurpose(bucketName),
        run: async () => {
            const response = await getS3Client({ region }).send(
                new GetObjectCommand({ Bucket: bucketName, Key: s3Key }),
            );
            if (response.Body === undefined) {
                throw new Error("S3 object has no body");
            }
            return Buffer.from(await response.Body.transformToByteArray());
        },
    });
}

/**
 * Generate pre-signed URL for S3 object.
 */
export async function generatePresignedUrl({
    s3Key,
    bucketName,
    expiresIn,
    region = config.EXPORT_CONVOS_AWS_S3_REGION,
    responseContentType,
    responseContentDisposition,
    responseCacheControl,
    signingDate = new Date(),
}: {
    s3Key: string;
    bucketName: string;
    expiresIn: number; // seconds
    region?: string;
    responseContentType?: string;
    responseContentDisposition?: string;
    responseCacheControl?: string;
    signingDate?: Date;
}): Promise<{ url: string; expiresAt: Date }> {
    const command = new GetObjectCommand({
        Bucket: bucketName,
        Key: s3Key,
        ResponseContentType: responseContentType,
        ResponseContentDisposition: responseContentDisposition,
        ResponseCacheControl: responseCacheControl,
    });

    const url = await dependencyCall({
        dependency: "s3",
        operation: "PresignGetObject",
        region,
        purpose: storagePurpose(bucketName),
        run: () =>
            getSignedUrl(getS3Client({ region }), command, {
                expiresIn,
                signingDate,
            }),
    });
    const expiresAt = new Date(signingDate.getTime() + expiresIn * 1000);

    return { url, expiresAt };
}

/**
 * Delete object from S3.
 */
export async function deleteFromS3({
    s3Key,
    bucketName,
    region = config.EXPORT_CONVOS_AWS_S3_REGION,
}: {
    s3Key: string;
    bucketName: string;
    region?: string;
}): Promise<void> {
    await dependencyCall({
        dependency: "s3",
        operation: "DeleteObject",
        region,
        purpose: storagePurpose(bucketName),
        run: () =>
            getS3Client({ region }).send(
                new DeleteObjectCommand({
                    Bucket: bucketName,
                    Key: s3Key,
                }),
                { abortSignal: AbortSignal.timeout(30_000) },
            ),
    });
}
