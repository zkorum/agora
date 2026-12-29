/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
const listeners = new Set<(active: boolean) => void>();
let statusUrl: URL | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

function scheduleCheck(): void {
    timer = setTimeout(() => {
        void checkStatus();
    }, 30_000);
}

async function checkStatus(): Promise<void> {
    if (!statusUrl) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
        controller.abort();
    }, 8_000);
    try {
        const response = await fetch(statusUrl, {
            cache: "no-store",
            credentials: "omit",
            referrerPolicy: "no-referrer",
            redirect: "error",
            signal: controller.signal,
        });
        if (
            response.status === 204 &&
            response.headers.get("X-Agora-Maintenance") === "off"
        ) {
            statusUrl = undefined;
            for (const listener of listeners) listener(false);
        }
    } catch {
        return;
    } finally {
        clearTimeout(timeout);
        timer = undefined;
        if (statusUrl && listeners.size) scheduleCheck();
    }
}

export function observeMaintenance({
    status,
    marker,
    origin,
}: {
    status: number;
    marker: unknown;
    origin: string;
}): boolean {
    if (typeof window === "undefined" || status !== 503 || marker !== "on")
        return false;
    if (statusUrl) return true;
    statusUrl = new URL(
        "/api/maintenance",
        new URL(origin, window.location.href),
    );
    if (listeners.size) scheduleCheck();
    for (const listener of listeners) listener(true);
    return true;
}

export function subscribeToMaintenance(listener: (active: boolean) => void) {
    listeners.add(listener);
    if (statusUrl) {
        listener(true);
        if (timer === undefined) scheduleCheck();
    }
    return () => {
        listeners.delete(listener);
    };
}
