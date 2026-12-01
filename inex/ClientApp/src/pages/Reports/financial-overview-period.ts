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
