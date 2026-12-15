import * as React from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Spin } from "antd";
import { ArrowUp, ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";

import { InExButton, Num } from "../../components/primitives";
import { getDistributionCategoryKeys, type CategoryDistributionProps } from "./category-distribution";
import { rankDashboardCategorySlices, type DashboardCategorySlice } from "./dashboard-utils";
import { dashboardFractionDigits } from "./dashboard-money";
import ReadOnlyDistributionLegend from "./ReadOnlyDistributionLegend";
import "./visual-dashboard.css";

const INCOME_COLORS = ["#319b88", "#69b6c7", "#7099ca", "#8bbda1", "#b1c8ce"];

export const IncomeDistribution = ({
    baseCurrency, categoryMode, slices: incomeSlices, parentName, autoExpanded, scopeKey, pending, error,
    missingRates, unavailable, onReturnToParents, onSelectCategory, canDrill, period, readOnly, variant = "donut",
}: CategoryDistributionProps & {
    canDrill?: (slice: DashboardCategorySlice) => boolean;
    variant?: "donut" | "compact";
}) => {
    const { t, i18n } = useTranslation();
    const titleId = useId();
    const comparison = period?.comparison;
    const changeId = (slice: DashboardCategorySlice) => `${titleId}-change-${slice.key}`;
    const legendLabel = (slice: DashboardCategorySlice) => period?.getLabel?.(slice) ?? slice.label;
    const [hoveredCategory, setHoveredCategory] = useState<string | null>(null);
    const [focusedCategory, setFocusedCategory] = useState<string | null>(null);
    const [otherExpanded, setOtherExpanded] = useState(false);
    const heading = useRef<HTMLHeadingElement>(null);
    const legend = useRef<HTMLOListElement>(null);
    const lastParentKey = useRef<string | null>(null);
    const slices = useMemo(() => readOnly ? incomeSlices : rankDashboardCategorySlices(
        incomeSlices.flatMap((slice) => slice.isOther ? slice.members ?? [] : [slice]),
        t("dashboard.categories.other"), 4,
    ), [incomeSlices, readOnly, t]);
    const categoryKeys = period ? getDistributionCategoryKeys(slices) : incomeSlices;
    const inspectedKey = hoveredCategory ?? focusedCategory;
    const highlightedSlice = slices.find((slice) => slice.key === inspectedKey
        || (otherExpanded && slice.members?.some((member) => member.key === inspectedKey)));
    const highlighted = highlightedSlice?.key;
    const compact = variant === "compact";
    const hasDonut = !compact && (slices.length > 1 || (Boolean(period) && slices.length === 1));
    const inspectedIncome = hasDonut ? highlightedSlice?.key === inspectedKey ? highlightedSlice
        : highlightedSlice?.members?.find((member) => member.key === inspectedKey) : undefined;
    const total = slices.reduce((sum, slice) => sum + slice.amount, 0);
    const periodTotal = period?.total ?? readOnly?.total ?? total;
    const chartShare = periodTotal > 0 ? Math.min(1, total / periodTotal) : 1;
    const locale = i18n.language;
    const color = (index: number) => slices[index].color ?? INCOME_COLORS[index % INCOME_COLORS.length];
    const StackSegment = readOnly ? "span" : "button";
    const percentFormatter = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
    const percentage = (amount: number, denominator = periodTotal) => {
        const share = denominator > 0 ? amount / denominator : 0;
        return share > 0 && share < 0.001
            ? t("dashboard.visual.smallShare", { percentage: percentFormatter.format(0.001) })
            : percentFormatter.format(share);
    };
    const money = (value: number) => new Intl.NumberFormat(locale, {
        style: "currency", currency: baseCurrency || "USD", ...(period ? {} : { maximumFractionDigits: 2 }),
    }).format(value);

    useEffect(() => {
        setHoveredCategory(null);
        setFocusedCategory(null);
        setOtherExpanded(false);
    }, [categoryKeys, parentName, categoryMode, scopeKey]);
    useEffect(() => {
        if (parentName && !autoExpanded) heading.current?.focus();
    }, [parentName, autoExpanded]);

    const returnToParents = () => {
        onReturnToParents?.();
        window.requestAnimationFrame(() => {
            const buttons = legend.current?.querySelectorAll<HTMLButtonElement>("[data-income-key]");
            (Array.from(buttons ?? []).find((button) => button.dataset.incomeKey === lastParentKey.current)
                ?? (lastParentKey.current == null ? buttons?.[0] : undefined))?.focus();
        });
    };
    const select = (slice: DashboardCategorySlice, returnFocusKey = slice.key) => {
        if (slice.isOther) {
            setOtherExpanded((current) => !current);
            return;
        }
        if (!parentName && categoryMode === "parent") lastParentKey.current = returnFocusKey;
        onSelectCategory?.(slice);
    };
    const showDrillHint = (slice: DashboardCategorySlice) => !parentName && categoryMode === "parent" && canDrill?.(slice);
    const totalLabel = parentName && !autoExpanded
        ? t("dashboard.visual.selectedTotal") : period?.totalLabel ?? t("dashboard.visual.incomeTotal");

    return (
        <section aria-labelledby={titleId} className="visual-dashboard-card visual-dashboard-income" data-qa="visual-income"
            onKeyDown={(event) => {
                if (event.key === "Escape" && parentName) {
                    event.preventDefault();
                    returnToParents();
                }
            }}>
            <div className="visual-dashboard-card__header">
                <div>
                    <h2 id={titleId} ref={heading} tabIndex={-1}>{t("dashboard.visual.incomeTitle")}</h2>
                    {parentName && !autoExpanded ? <p data-qa="visual-income-context">
                        {parentName}
                        {compact && !pending && !error && !missingRates.length && slices.length > 0 && (
                            <span className="visual-dashboard-income__context-total">
                                <Num accessibleLabel={t("dashboard.visual.selectedTotal")} currency={baseCurrency} currencySize="sm"
                                    fractionDigits="currency" kind="neutral" locale={locale} value={total} wrap />
                            </span>
                        )}
                    </p> : null}
                </div>
                {parentName ? <InExButton aria-label={t("dashboard.visual.backToCategories")} icon={<ChevronLeft size={15} />} kind="ghost" onClick={returnToParents} size="sm">
                    {t("dashboard.visual.allCategories")}
                </InExButton> : null}
            </div>
            <Spin spinning={pending} tip={t("dashboard.categories.loading")}>
                {error ? <div className="visual-dashboard-state" role="alert">{t("dashboard.categories.error")}</div>
                    : pending ? <div className="visual-dashboard-state" />
                        : missingRates.length > 0 || readOnly?.total === null ? unavailable(missingRates)
                            : slices.length === 0 ? (
                                <div className="visual-dashboard-income__empty" role="status">
                                    <ArrowUp aria-hidden="true" size={22} /><p>{period?.emptyLabel ?? t("dashboard.visual.incomeEmpty")}</p>
                                </div>
                            ) : (
                                <div className={hasDonut ? "visual-dashboard-income__layout" : "visual-dashboard-income__single"}>
                                    {compact && Number.isFinite(periodTotal) && periodTotal > 0 && (
                                        <div className="visual-dashboard-income__stack" data-qa="visual-income-stack" aria-hidden="true">
                                            {slices.map((slice, index) => (
                                                <StackSegment key={slice.key} {...(!readOnly && { type: "button", tabIndex: -1 })}
                                                    onMouseDown={(event) => event.preventDefault()}
                                                    onMouseEnter={() => setHoveredCategory(slice.key)}
                                                    onMouseLeave={() => setHoveredCategory(null)}
                                                    onClick={readOnly ? undefined : () => select(slice)}
                                                    style={{
                                                        width: (slice.amount / periodTotal) * 100 + "%",
                                                        background: color(index),
                                                        opacity: highlighted && highlighted !== slice.key ? 0.3 : 1,
                                                    }} />
                                            ))}
                                        </div>
                                    )}
                                    {!compact && (
                                        <div className={hasDonut ? "visual-dashboard-donut visual-dashboard-income__donut" : "visual-dashboard-income__total"}>
                                            {hasDonut ? <div className="visual-dashboard-donut__chart" aria-hidden="true" data-qa="visual-income-chart">
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <PieChart>
                                                        <Pie data={slices} dataKey="amount" nameKey="label" innerRadius="86%" outerRadius="98%"
                                                            startAngle={90} endAngle={90 - 360 * chartShare} isAnimationActive={false}
                                                            paddingAngle={0} stroke="none"
                                                            onClick={(_, index) => select(slices[index])}
                                                            onMouseEnter={(_, index) => setHoveredCategory(slices[index].key)}
                                                            onMouseLeave={() => setHoveredCategory(null)}>
                                                            {slices.map((slice, index) => <Cell key={slice.key} fill={INCOME_COLORS[index]}
                                                                fillOpacity={highlighted && highlighted !== slice.key ? 0.3 : 1}
                                                                style={{ cursor: "pointer", transition: "fill-opacity 160ms ease" }} />)}
                                                        </Pie>
                                                    </PieChart>
                                                </ResponsiveContainer>
                                            </div> : null}
                                            <div className={hasDonut ? "visual-dashboard-donut__center visual-dashboard-income-center" : undefined} data-qa="visual-income-center">
                                                <span className={hasDonut ? "visual-dashboard-income-center__label" : undefined}>{inspectedIncome?.label ?? totalLabel}</span>
                                                <Num dataQa="visual-income-total" currency={baseCurrency} currencySize="sm" fractionDigits={period ? "currency" : highlightedSlice ? 2 : dashboardFractionDigits(total)} kind="neutral" locale={locale} value={inspectedIncome?.amount ?? total} />
                                                {hasDonut ? <span className="visual-dashboard-income-center__share" data-qa="visual-income-share" aria-hidden={!inspectedIncome}>
                                                    {inspectedIncome ? t("dashboard.visual.incomeShare", { percentage: percentage(inspectedIncome.amount) }) : "\u00a0"}
                                                </span> : null}
                                            </div>
                                        </div>
                                    )}
                                    {readOnly ? <ReadOnlyDistributionLegend key={scopeKey} label={t("dashboard.categories.incomeSummary")}
                                        slices={slices} distribution={readOnly} currency={baseCurrency} percentage={percentage} color={color} />
                                    : <ol aria-label={t("dashboard.categories.incomeSummary")} className="visual-dashboard-legend visual-dashboard-income__legend" ref={legend}>
                                        {slices.map((slice, index) => (
                                            <li key={slice.key}>
                                                <button type="button" data-income-key={slice.key}
                                                    aria-describedby={comparison ? changeId(slice) : undefined}
                                                    aria-label={t("dashboard.visual.selectCategory", { category: legendLabel(slice), percentage: percentage(slice.amount), amount: money(slice.amount) })}
                                                    aria-expanded={slice.isOther ? otherExpanded : undefined}
                                                    className={highlighted === slice.key ? "is-highlighted" : undefined}
                                                    onFocus={() => setFocusedCategory(slice.key)} onBlur={() => setFocusedCategory(null)}
                                                    onMouseEnter={() => setHoveredCategory(slice.key)} onMouseLeave={() => setHoveredCategory(null)}
                                                    onClick={() => select(slice)}>
                                                    <span aria-hidden="true" className="visual-dashboard-swatch" style={{ background: INCOME_COLORS[index] }} />
                                                    <span className="visual-dashboard-legend__name">{legendLabel(slice)}</span>
                                                    <strong className="visual-dashboard-legend__percentage">{percentage(slice.amount)}</strong>
                                                    <span className="visual-dashboard-legend__amount"><Num currency={baseCurrency} currencySize="sm" fractionDigits={period ? "currency" : dashboardFractionDigits(slice.amount)} kind="neutral" locale={locale} value={slice.amount} /></span>
                                                    {period && <span className="visual-dashboard-legend__change">{comparison?.renderChange(slice, changeId(slice))}</span>}
                                                    {slices.length === 1 && showDrillHint(slice) ? <span className="visual-dashboard-income__drill">{t("dashboard.visual.viewBreakdown")}<ChevronRight size={13} aria-hidden="true" /></span> : null}
                                                </button>
                                                {slice.isOther && otherExpanded && slice.members ? (
                                                    <ol className="visual-dashboard-legend__members">
                                                        {slice.members.map((member) => <li key={member.key}>
                                                            <button type="button" data-income-member-key={member.key}
                                                                aria-describedby={comparison ? changeId(member) : undefined}
                                                                aria-label={t("dashboard.visual.selectCategory", { category: legendLabel(member), percentage: percentage(member.amount), amount: money(member.amount) })}
                                                                onFocus={() => setFocusedCategory(member.key)} onBlur={() => setFocusedCategory(null)}
                                                                onMouseEnter={() => setHoveredCategory(member.key)} onMouseLeave={() => setHoveredCategory(null)}
                                                                onClick={() => select(member, "other")}>
                                                                <span>{legendLabel(member)} · {percentage(member.amount)}</span>
                                                                <Num currency={baseCurrency} currencySize="sm" fractionDigits={period ? "currency" : 2} kind="neutral" locale={locale} value={member.amount} />
                                                                {period && <span className="visual-dashboard-legend__change">{comparison?.renderChange(member, changeId(member))}</span>}
                                                            </button>
                                                        </li>)}
                                                    </ol>
                                                ) : null}
                                            </li>
                                        ))}
                                    </ol>}
                                </div>
                            )}
            </Spin>
        </section>
    );
};
