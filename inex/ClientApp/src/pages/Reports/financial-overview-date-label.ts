import { overviewDateFormat, type OverviewRange } from "./financial-overview-period";

export function formatOverviewComparisonRange(
    [start, end]: OverviewRange,
    locale: string,
    formatYear: (year: string) => string,
): string {
    // The report uses local calendar dates. Format those same dates at UTC midnight.
    const first = new Date(`${start.format(overviewDateFormat)}T00:00:00Z`);
    const last = new Date(`${end.format(overviewDateFormat)}T00:00:00Z`);
    const yearOptions = { year: "numeric", timeZone: "UTC" } as const;
    const wholeMonth = start.date() === 1 && start.isSame(end, "month") && end.date() === end.daysInMonth();
    const wholeYear = start.isSame(end, "year") && start.month() === 0 && start.date() === 1
        && end.month() === 11 && end.date() === 31;

    if (wholeYear) {
        return formatYear(new Intl.DateTimeFormat(locale, yearOptions).format(first));
    }

    const formatter = new Intl.DateTimeFormat(locale, {
        ...yearOptions,
        month: "long",
        day: wholeMonth ? undefined : "numeric",
    });
    const russian = /^ru\b/i.test(locale);
    let label = formatter.format(first);
    if (!wholeMonth && first.getTime() !== last.getTime()) {
        if (typeof formatter.formatRange === "function") {
            label = formatter.formatRange(first, last);
        } else {
            const sameRussianMonth = russian && start.isSame(end, "month");
            const startFormatter = start.isSame(end, "year")
                ? new Intl.DateTimeFormat(locale, {
                    day: "numeric", month: sameRussianMonth ? undefined : "long", timeZone: "UTC",
                })
                : formatter;
            const separator = sameRussianMonth ? "–" : " – ";
            label = `${startFormatter.format(first)}${separator}${formatter.format(last)}`;
        }
    }

    // Russian interval patterns already inflect the month. Drop the abbreviated year marker.
    return russian ? label.replace(/\s+г\.(?=\s|$)/g, "") : label;
}
