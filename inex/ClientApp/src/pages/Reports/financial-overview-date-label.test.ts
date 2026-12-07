import dayjs from "dayjs";
import { formatOverviewComparisonRange } from "./financial-overview-date-label";
import { readOverviewCustomRange } from "./financial-overview-period";
import en from "../../../public/locales/en/translation.json";
import ru from "../../../public/locales/ru/translation.json";

const formatYear = {
    en: (year: string) => en.reports.overview.comparisonYear.replace("{{year}}", year),
    ru: (year: string) => ru.reports.overview.comparisonYear.replace("{{year}}", year),
};

describe("formatOverviewComparisonRange", () => {
    it.each([
        ["2026-11-03", "2026-11-03", "3 ноября 2026"],
        ["2026-10-01", "2026-10-31", "октябрь 2026"],
        ["2024-02-01", "2024-02-29", "февраль 2024"],
        ["2024-01-01", "2024-12-31", "2024 год"],
        ["2025-01-01", "2025-12-31", "2025 год"],
        ["2026-11-01", "2026-11-03", "1–3 ноября 2026"],
        ["2026-02-06", "2026-03-14", "6 февраля – 14 марта 2026"],
        ["2026-09-27", "2026-10-03", "27 сентября – 3 октября 2026"],
        ["2025-12-15", "2026-01-14", "15 декабря 2025 – 14 января 2026"],
    ])("formats %s through %s in Russian", (start, end, expected) => {
        const range = readOverviewCustomRange(start, end);
        if (!range) throw new Error("Invalid test range");
        expect(formatOverviewComparisonRange(range, "ru", formatYear.ru)).toBe(expected);
    });

    it("uses the English month and year formats", () => {
        expect(formatOverviewComparisonRange([dayjs("2026-10-01"), dayjs("2026-10-31")], "en", formatYear.en))
            .toBe("October 2026");
        expect(formatOverviewComparisonRange([dayjs("2025-01-01"), dayjs("2025-12-31")], "en", formatYear.en))
            .toBe("2025");
    });

    it.each([
        ["2026-11-01", "2026-11-03", "November 1–3, 2026"],
        ["2025-12-15", "2026-01-14", "December 15, 2025–January 14, 2026"],
    ])("keeps English date boundaries for %s through %s", (start, end, expected) => {
        const label = formatOverviewComparisonRange([dayjs(start), dayjs(end)], "en", formatYear.en);
        expect(label.replace(/\s*–\s*/g, "–")).toBe(expected);
    });

    it("uses calendar dates regardless of the endpoints' time of day", () => {
        expect(formatOverviewComparisonRange([
            dayjs("2024-02-29").startOf("day"), dayjs("2024-02-29").endOf("day"),
        ], "ru-RU", formatYear.ru)).toBe("29 февраля 2024");
    });

    it("keeps a compact Russian range when Intl has no formatRange", () => {
        const prototype = Intl.DateTimeFormat.prototype;
        const original = prototype.formatRange;
        Reflect.set(prototype, "formatRange", undefined);
        try {
            expect(formatOverviewComparisonRange([dayjs("2026-11-01"), dayjs("2026-11-03")], "ru", formatYear.ru))
                .toBe("1–3 ноября 2026");
            expect(formatOverviewComparisonRange([dayjs("2026-02-06"), dayjs("2026-03-14")], "ru", formatYear.ru))
                .toBe("6 февраля – 14 марта 2026");
        } finally {
            Reflect.set(prototype, "formatRange", original);
        }
    });
});
