import { useId, useRef, useState, type ElementRef } from "react";
import { Checkbox, DatePicker, Select } from "antd";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import {
    isOverviewDate, overviewDateFormat, overviewPresets, type OverviewComparisonPeriod,
    type OverviewPeriod, type OverviewPreset, type OverviewRange,
} from "./financial-overview-period";
import "./financial-overview.css";

const selectablePresets = [...overviewPresets, "custom"] as const;

function isWholeMonth([start, end]: OverviewRange) {
    return start.date() === 1 && start.isSame(end, "month") && end.date() === end.daysInMonth();
}

export default function FinancialOverviewPeriodControls({ period: { preset, range }, comparison, onCompareChange }: {
    period: OverviewPeriod;
    comparison?: OverviewComparisonPeriod;
    onCompareChange: (enabled: boolean) => void;
}) {
    const { t, i18n } = useTranslation();
    const [, setParams] = useSearchParams();
    const [calendarOpen, setCalendarOpen] = useState(false);
    const picker = useRef<ElementRef<typeof DatePicker.RangePicker>>(null);
    const id = useId();
    let comparisonDescription: string | undefined;
    if (comparison) {
        const { primary, reference } = comparison;
        const useMonthNames = isWholeMonth(primary) && reference !== null && isWholeMonth(reference);
        const formatter = new Intl.DateTimeFormat(i18n.language, useMonthNames
            ? { month: "long", year: "numeric" }
            : { dateStyle: "medium" });
        const formatRange = ([start, end]: OverviewRange) => {
            const first = formatter.format(start.toDate());
            return useMonthNames || start.isSame(end, "day") ? first : `${first} – ${formatter.format(end.toDate())}`;
        };
        comparisonDescription = reference
            ? t("reports.overview.comparisonRanges", { primary: formatRange(primary), reference: formatRange(reference) })
            : `${formatRange(primary)} · ${t("reports.overview.referenceRangeUnavailable")}`;
    }

    return (
        <div className="overview-period" role="group" aria-label={t("reports.periodControl")}>
            <Select<OverviewPreset | "custom">
                aria-label={t("reports.overview.presetControl")}
                className="overview-period__preset"
                value={preset}
                options={selectablePresets.map((value) => ({
                    value,
                    label: t(`reports.overview.presets.${value}`),
                }))}
                onSelect={(value) => {
                    if (value === "custom") {
                        setCalendarOpen(true);
                        window.requestAnimationFrame(() => picker.current?.focus({ preventScroll: true }));
                    } else if (value !== preset) {
                        setCalendarOpen(false);
                        setParams(value === "currentMonth" ? {} : { period: value });
                    }
                }}
            />
            <label className="overview-period__label" htmlFor={`${id}-start`}>{t("reports.overview.startDate")}</label>
            <label className="overview-period__label" htmlFor={`${id}-end`}>{t("reports.overview.endDate")}</label>
            <DatePicker.RangePicker
                allowClear={false}
                className="overview-period__range"
                classNames={{ popup: { root: "overview-period-popup" } }}
                disabledDate={(date) => !isOverviewDate(date)}
                format={overviewDateFormat}
                id={{ start: `${id}-start`, end: `${id}-end` }}
                open={calendarOpen}
                placeholder={[t("reports.overview.startDate"), t("reports.overview.endDate")]}
                ref={picker}
                value={comparison?.primary ?? range}
                onOpenChange={setCalendarOpen}
                onChange={(dates) => {
                    const [start, end] = dates ?? [];
                    if (!start || !end || !isOverviewDate(start) || !isOverviewDate(end) || start.isAfter(end, "day")) return;
                    setParams({ start: start.format(overviewDateFormat), end: end.format(overviewDateFormat) });
                }}
            />
            <Checkbox className="overview-period__compare" checked={Boolean(comparison)}
                onChange={(event) => onCompareChange(event.target.checked)}>
                {t("reports.overview.compare")}
            </Checkbox>
            {comparisonDescription && <div className="overview-period__dates" aria-live="polite">{comparisonDescription}</div>}
        </div>
    );
}
