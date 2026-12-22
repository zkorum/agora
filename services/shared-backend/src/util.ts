interface IsUserLoggedInProps {
    now: Date;
    sessionExpiry: Date;
}

export function isUserLoggedIn({
    now,
    sessionExpiry,
}: IsUserLoggedInProps): boolean {
    return sessionExpiry > now;
}
