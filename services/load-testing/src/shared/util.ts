/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
export function nowZeroMs(): Date {
    const now = new Date();
    now.setMilliseconds(0);
    return now;
}

export function calculatePercentage(numerator: number, denominator: number) {
    if (denominator <= 0) {
        return 0;
    }
    const percentage = (numerator / denominator) * 100;
    if (percentage >= 1) {
        return Math.round(percentage);
    }
    return percentage;
}
