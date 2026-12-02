import dayjs, { type Dayjs } from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";

dayjs.extend(customParseFormat);

export const overviewDateFormat = "YYYY-MM-DD";
export const overviewPresets = [
    "currentMonth", "previousMonth", "lastThreeMonths", "lastSixMonths", "currentYear", "previousYear",
] as const;

export type OverviewPreset = typeof overviewPresets[number];
export type OverviewRange = [Dayjs, Dayjs];
export interface OverviewPeriod {
    preset: OverviewPreset | "custom";
    range: OverviewRange;
}

export interface OverviewComparisonPeriod {
    primary: OverviewRange;
    reference: OverviewRange | null;
}

export const getOverviewTransactionRange = ([start, end]: OverviewRange): [number, number] => [
    start.startOf("day").unix(), end.endOf("day").unix(),
];

export const isOverviewDate = (date: Dayjs) => date.isValid()
    && date.startOf("day").unix() > 0 && date.year() <= 9999;

export function readOverviewCustomRange(start: string | null, end: string | null): OverviewRange | null {
    if (!start || !end) return null;
    const first = dayjs(start, overviewDateFormat, true);
    const last = dayjs(end, overviewDateFormat, true);
    return isOverviewDate(first) && isOverviewDate(last) && !first.isAfter(last, "day") ? [first, last] : null;
}

export function getOverviewPresetRange(preset: OverviewPreset, now: Dayjs): OverviewRange {
    switch (preset) {
        case "previousMonth": {
            const month = now.subtract(1, "month");
            return [month.startOf("month"), month.endOf("month")];
        }
        case "lastThreeMonths":
            return [now.subtract(2, "month").startOf("month"), now.endOf("month")];
        case "lastSixMonths":
            return [now.subtract(5, "month").startOf("month"), now.endOf("month")];
        case "currentYear":
            return [now.startOf("year"), now.endOf("year")];
        case "previousYear": {
            const year = now.subtract(1, "year");
            return [year.startOf("year"), year.endOf("year")];
        }
        case "currentMonth":
            return [now.startOf("month"), now.endOf("month")];
    }
}

export function readOverviewPeriod(params: URLSearchParams, now = dayjs()): OverviewPeriod {
    const custom = readOverviewCustomRange(params.get("start"), params.get("end"));
    if (custom) return { preset: "custom", range: custom };

    const preset = overviewPresets.find((value) => value === params.get("period")) ?? "currentMonth";
    return { preset, range: getOverviewPresetRange(preset, now) };
}

export function getOverviewComparisonPeriod(
    { preset, range }: OverviewPeriod, now: Dayjs,
): OverviewComparisonPeriod {
    const [start, selectedEnd] = range;
    // The existing presets select whole calendar periods. Compare their elapsed portion
    // for the active month and year, without changing the preset or its saved dates.
    const end = (preset === "currentMonth" || preset === "currentYear") && selectedEnd.isAfter(now, "day")
        ? now.endOf("day") : selectedEnd;
    const primary: OverviewRange = [start, end];
    const monthStart = start.isSame(start.startOf("month"), "day");
    const monthEnd = end.isSame(end.endOf("month"), "day");
    const elapsedYear = (preset === "currentYear" && end.isBefore(selectedEnd, "day"))
        || (preset === "custom" && start.isSame(now.startOf("year"), "day") && end.isSame(now, "day")
            && !start.isSame(end, "month") && !end.isSame(now.endOf("year"), "day"));
    let reference: OverviewRange;

    if (elapsedYear) {
        reference = [start.subtract(1, "year"), end.subtract(1, "year")];
    } else if (monthStart && monthEnd) {
        const monthCount = end.startOf("month").diff(start.startOf("month"), "month") + 1;
        reference = [start.subtract(monthCount, "month"), start.subtract(1, "day")];
    } else if (preset === "currentMonth" || (monthStart && start.isSame(now, "month") && end.isSame(now, "day"))) {
        reference = [start.subtract(1, "month"), end.subtract(1, "month")];
    } else {
        const dayCount = end.startOf("day").diff(start.startOf("day"), "day") + 1;
        reference = [start.subtract(dayCount, "day"), start.subtract(1, "day")];
        if (reference[1].startOf("day").diff(reference[0].startOf("day"), "day") + 1 !== dayCount) {
            return { primary, reference: null };
        }
    }

    const [referenceStart, referenceEnd] = reference;
    const validReference = reference.every(isOverviewDate)
        && !referenceStart.isAfter(referenceEnd, "day") && referenceEnd.isBefore(start, "day");
    return { primary, reference: validReference ? reference : null };
}
