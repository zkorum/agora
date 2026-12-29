const origin: unknown = import.meta.env.VITE_API_ORIGIN;
const api =
  origin ?? (import.meta.env.DEV ? "http://127.0.0.1:8084" : undefined);
const prefix =
  typeof api === "string" && api
    ? `${api.replace(/\/$/, "")}/api/v1/media/images/`
    : undefined;

export function isApiImage(source: string) {
  return prefix !== undefined && source.startsWith(prefix);
}

export function isManagedImage(source: string) {
  return (
    prefix !== undefined &&
    isApiImage(source) &&
    /^[A-Za-z0-9_-]{22}$/.test(source.slice(prefix.length))
  );
}

export function managedLogoUrls(source: string) {
  const master = source.replace(/\/logo-v1$/, "");
  return isManagedImage(master)
    ? { normalized: `${master}/logo-v1`, master }
    : undefined;
}

export function coverImageSrcset(source: string) {
  return isManagedImage(source)
    ? `${source}/cover-800-v1 800w, ${source}/cover-1600-v1 1600w`
    : undefined;
}
