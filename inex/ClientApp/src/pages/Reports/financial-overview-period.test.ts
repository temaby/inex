import dayjs from "dayjs";
import { formatTransactionFilterDateTime } from "../../store/transactions/transactions-api";
import {
    getOverviewPresetRange, getOverviewTransactionRange, overviewDateFormat, readOverviewCustomRange, readOverviewPeriod, type OverviewPreset,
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
