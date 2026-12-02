import dayjs from "dayjs";
import { formatTransactionFilterDateTime } from "../../store/transactions/transactions-api";
import {
    getOverviewComparisonPeriod, getOverviewPresetRange, getOverviewTransactionRange,
    overviewDateFormat, readOverviewCustomRange, readOverviewPeriod, type OverviewPreset,
} from "./financial-overview-period";

vi.mock("../../utils/apiClient", () => ({ default: vi.fn() }));

const now = dayjs("2026-01-15");

describe("financial overview calendar periods", () => {
    it.each<[OverviewPreset, string, string]>([
        ["currentMonth", "2026-01-01", "2026-01-31"],
        ["previousMonth", "2025-12-01", "2025-12-31"],
        ["lastThreeMonths", "2025-11-01", "2026-01-31"],
        ["lastSixMonths", "2025-08-01", "2026-01-31"],
        ["currentYear", "2026-01-01", "2026-12-31"],
        ["previousYear", "2025-01-01", "2025-12-31"],
    ])("uses inclusive calendar dates for %s", (preset, start, end) => {
        expect(getOverviewPresetRange(preset, now).map((date) => date.format(overviewDateFormat))).toEqual([start, end]);
    });

    it.each([
        ["2026-03-15", "2026-04-20"],
        ["2026-03-29", "2026-03-29"],
        ["2025-12-27", "2026-01-02"],
        ["2024-02-29", "2024-02-29"],
    ])("serializes %s to %s as inclusive local calendar days", (start, end) => {
        const selection = readOverviewPeriod(new URLSearchParams({ start, end }), now);
        expect(selection.preset).toBe("custom");
        expect(getOverviewTransactionRange(selection.range).map(formatTransactionFilterDateTime))
            .toEqual([`${start}T00:00:00`, `${end}T23:59:59`]);
    });

    it.each([
        ["2026-03-15", null],
        [null, "2026-04-20"],
        ["2026-04-20", "2026-03-15"],
        ["2026-02-29", "2026-03-01"],
        ["2026-3-1", "2026-03-15"],
    ])("rejects incomplete, reversed, or invalid dates %s to %s", (start, end) => {
        expect(readOverviewCustomRange(start, end)).toBeNull();
    });

    it("defaults to the current month on initial or invalid URL values", () => {
        expect(readOverviewPeriod(new URLSearchParams(), now).preset).toBe("currentMonth");
        expect(readOverviewPeriod(new URLSearchParams({ period: "invalid", start: "2026-01-13" }), now).range
            .map((date) => date.format(overviewDateFormat))).toEqual(["2026-01-01", "2026-01-31"]);
    });
});

describe("financial overview comparison periods", () => {
    it.each([
        ["currentMonth", "2026-11-20", "2026-11-01", "2026-11-20", "2026-10-01", "2026-10-20"],
        ["currentMonth", "2024-03-30", "2024-03-01", "2024-03-30", "2024-02-01", "2024-02-29"],
        ["currentMonth", "2026-11-30", "2026-11-01", "2026-11-30", "2026-10-01", "2026-10-31"],
        ["previousMonth", "2026-01-15", "2025-12-01", "2025-12-31", "2025-11-01", "2025-11-30"],
        ["lastThreeMonths", "2026-12-02", "2026-10-01", "2026-12-31", "2026-07-01", "2026-09-30"],
        ["lastSixMonths", "2026-02-16", "2025-09-01", "2026-02-28", "2025-03-01", "2025-08-31"],
        ["currentYear", "2024-02-29", "2024-01-01", "2024-02-29", "2023-01-01", "2023-02-28"],
        ["currentYear", "2026-01-31", "2026-01-01", "2026-01-31", "2025-01-01", "2025-01-31"],
        ["previousYear", "2027-01-10", "2026-01-01", "2026-12-31", "2025-01-01", "2025-12-31"],
    ])("compares the %s preset on %s", (preset, today, start, end, priorStart, priorEnd) => {
        const now = dayjs(today);
        const period = readOverviewPeriod(new URLSearchParams({ period: preset }), now);
        const { primary, reference } = getOverviewComparisonPeriod(period, now);
        expect(primary.map((date) => date.format(overviewDateFormat))).toEqual([start, end]);
        expect(reference?.map((date) => date.format(overviewDateFormat))).toEqual([priorStart, priorEnd]);
    });

    it.each([
        ["2026-03-15", "2026-04-20", "2026-02-06", "2026-03-14"],
        ["2026-03-29", "2026-03-29", "2026-03-28", "2026-03-28"],
        ["2025-12-27", "2026-01-02", "2025-12-20", "2025-12-26"],
        ["2024-02-29", "2024-02-29", "2024-02-28", "2024-02-28"],
        ["2024-02-01", "2024-02-29", "2024-01-01", "2024-01-31"],
        ["2026-01-01", "2026-12-31", "2025-01-01", "2025-12-31"],
        ["2026-04-01", "2026-04-20", "2026-03-01", "2026-03-20"],
        ["2026-01-01", "2026-04-20", "2025-01-01", "2025-04-20"],
    ])("compares a custom selection from %s to %s", (start, end, priorStart, priorEnd) => {
        const now = dayjs("2026-04-20");
        const period = readOverviewPeriod(new URLSearchParams({ start, end }), now);
        const { primary, reference } = getOverviewComparisonPeriod(period, now);
        expect(primary).toEqual(period.range);
        expect(reference?.map((date) => date.format(overviewDateFormat))).toEqual([priorStart, priorEnd]);
        expect(reference?.[1].isBefore(primary[0], "day")).toBe(true);
    });

    it("does not produce a reference filter outside supported timestamps", () => {
        const period = readOverviewPeriod(new URLSearchParams({ start: "1970-01-15", end: "1970-02-15" }), now);
        expect(getOverviewComparisonPeriod(period, now).reference).toBeNull();
    });
});
