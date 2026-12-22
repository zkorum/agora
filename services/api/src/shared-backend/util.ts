/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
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
