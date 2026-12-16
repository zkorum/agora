/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
// Older supported browsers expose `aborted` but not `throwIfAborted` or `reason`.
export function throwIfAborted(signal: AbortSignal): void {
    if (!signal.aborted) return;
    const reason: unknown = signal.reason;
    if (reason instanceof Error || reason instanceof DOMException) throw reason;
    throw new DOMException("Aborted", "AbortError");
}
