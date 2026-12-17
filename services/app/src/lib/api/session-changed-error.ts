// The tab must re-read its session with a fresh client before acting as
// the new device. Retrying a pending submission under that key is unsafe.
export class SessionChangedError extends Error {
  constructor() {
    super("The session changed. Refresh before continuing.");
  }
}
