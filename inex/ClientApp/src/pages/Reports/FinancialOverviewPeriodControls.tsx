import { useEffect, useId, useRef, useState, type ElementRef } from "react";
import { Checkbox, DatePicker, Select, Tooltip } from "antd";
import { Info } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { formatOverviewComparisonRange } from "./financial-overview-date-label";
import {
    isOverviewDate, overviewDateFormat, overviewPresets, type OverviewComparisonPeriod,
    type OverviewPeriod, type OverviewPreset,
} from "./financial-overview-period";
import "./financial-overview.css";

const selectablePresets = [...overviewPresets, "custom"] as const;

export default function FinancialOverviewPeriodControls({
    period: { preset, range }, comparison, comparing, onCompareChange,
}: {
    period: OverviewPeriod;
    comparison: OverviewComparisonPeriod;
    comparing: boolean;
    onCompareChange: (enabled: boolean) => void;
}) {
    const { t, i18n } = useTranslation();
    const [, setParams] = useSearchParams();
    const [calendarOpen, setCalendarOpen] = useState(false);
    const [comparisonInfo, setComparisonInfo] = useState<"closed" | "hovered" | "focused" | "activated">("closed");
    const comparisonInfoOpen = comparisonInfo !== "closed";
    const picker = useRef<ElementRef<typeof DatePicker.RangePicker>>(null);
    const id = useId();
    const comparisonDescription = !comparing ? t("reports.overview.comparisonHelp") : comparison.reference
        ? t("reports.overview.comparisonRange", {
            reference: formatOverviewComparisonRange(
                comparison.reference, i18n.language, (year) => t("reports.overview.comparisonYear", { year }),
            ),
        }) : t("reports.overview.referenceRangeUnavailable");

    useEffect(() => {
        if (!comparisonInfoOpen) return;
        const dismissOnEscape = (event: KeyboardEvent) => {
            if (event.key === "Escape") setComparisonInfo("closed");
        };
        document.addEventListener("keydown", dismissOnEscape);
        return () => document.removeEventListener("keydown", dismissOnEscape);
    }, [comparisonInfoOpen]);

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
                value={comparing ? comparison.primary : range}
                onOpenChange={setCalendarOpen}
                onChange={(dates) => {
                    const [start, end] = dates ?? [];
                    if (!start || !end || !isOverviewDate(start) || !isOverviewDate(end) || start.isAfter(end, "day")) return;
                    setParams({ start: start.format(overviewDateFormat), end: end.format(overviewDateFormat) });
                }}
            />
            <div className="overview-period__comparison">
                <Checkbox className="overview-period__compare" checked={comparing}
                    onChange={(event) => onCompareChange(event.target.checked)}>
                    {t("reports.overview.compare")}
                </Checkbox>
                <Tooltip title={comparisonDescription} trigger={["hover", "click"]}
                    open={comparisonInfoOpen}
                    onOpenChange={(open) => setComparisonInfo((current) => current === "focused" ? current : (open ? "hovered" : "closed"))}
                    forceRender fresh
                    classNames={{ root: "overview-comparison-tooltip" }}>
                    <button type="button" className="overview-period__info"
                        aria-label={t("reports.overview.comparisonInfo")}
                        onClick={() => setComparisonInfo(comparisonInfo === "activated" ? "closed" : "activated")}
                        onFocus={(event) => {
                            if (event.currentTarget.matches(":focus-visible")) setComparisonInfo("focused");
                        }}
                        onBlur={() => setComparisonInfo("closed")}>
                        <Info size={16} aria-hidden="true" />
                    </button>
                </Tooltip>
            </div>
        </div>
    );
}
