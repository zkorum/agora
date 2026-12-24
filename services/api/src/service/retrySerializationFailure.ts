export async function retrySerializationFailure<T>(
    transaction: () => Promise<T>,
): Promise<T> {
    try {
        return await transaction();
    } catch (error) {
        const cause =
            (error instanceof Error ? error.cause : undefined) ?? error;
        if (
            typeof cause !== "object" ||
            cause === null ||
            !("code" in cause) ||
            cause.code !== "40001"
        )
            throw error;
        return await transaction();
    }
}
