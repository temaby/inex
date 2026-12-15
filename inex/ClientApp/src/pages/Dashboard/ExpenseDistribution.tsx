import * as React from "react";
import { useEffect, useId, useRef, useState } from "react";
import { Spin } from "antd";
import { ArrowDown, ChevronLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";

import { InExButton, Num, SegmentedControl } from "../../components/primitives";
import { getDistributionCategoryKeys, type CategoryDistributionProps, type ReadOnlyCategoryDistribution } from "./category-distribution";
import type { DashboardCategoryMode, DashboardCategorySlice } from "./dashboard-utils";
import { dashboardFractionDigits } from "./dashboard-money";
import ReadOnlyDistributionLegend from "./ReadOnlyDistributionLegend";
import "./visual-dashboard.css";

const EXPENSE_CATEGORY_COLORS = ["#d87366", "#e8a15b", "#9c89ca", "#739fc6", "#d9ac50", "#ce81a0", "#bd79a0", "#8b82bb", "#b98c73"];

type ExpenseDistributionProps = CategoryDistributionProps & (
    | { readOnly?: never; categoryModeLabel?: string; onCategoryModeChange: (mode: DashboardCategoryMode) => void }
    | { readOnly: ReadOnlyCategoryDistribution; categoryModeLabel?: never; onCategoryModeChange?: never }
);

export const ExpenseDistribution = ({
    baseCurrency, categoryMode, slices, parentName, autoExpanded, scopeKey, pending, error,
    missingRates, unavailable, categoryModeLabel, onCategoryModeChange, onReturnToParents, onSelectCategory, period,
    readOnly,
}: ExpenseDistributionProps) => {
    const { t, i18n } = useTranslation();
    const titleId = useId();
    const comparison = period?.comparison;
    const categoryKeys = period ? getDistributionCategoryKeys(slices) : slices;
    const changeId = (slice: DashboardCategorySlice) => `${titleId}-change-${slice.key}`;
    const legendLabel = (slice: DashboardCategorySlice) => period?.getLabel?.(slice) ?? slice.label;
    const [hoveredCategory, setHoveredCategory] = useState<string | null>(null);
    const [focusedCategory, setFocusedCategory] = useState<string | null>(null);
    const [otherExpanded, setOtherExpanded] = useState(false);
    const inspectedKey = hoveredCategory ?? focusedCategory;
    const highlightedSlice = slices.find((slice) => slice.key === inspectedKey
        || (otherExpanded && slice.members?.some((member) => member.key === inspectedKey)));
    const highlightedCategory = highlightedSlice?.key;
    const inspectedExpense = highlightedSlice?.key === inspectedKey ? highlightedSlice
        : highlightedSlice?.members?.find((member) => member.key === inspectedKey);
    const expenseHeading = useRef<HTMLHeadingElement>(null);
    const lastParentKey = useRef<string | null>(null);
    const legendRef = useRef<HTMLOListElement>(null);
    const sliceTotal = slices.reduce((sum, slice) => sum + slice.amount, 0);
    const totalExpense = readOnly?.total ?? sliceTotal;
    const periodTotal = period?.total ?? totalExpense;
    const chartShare = periodTotal > 0 ? Math.min(1, sliceTotal / periodTotal) : 1;
    const color = (index: number) => slices[index].color ?? EXPENSE_CATEGORY_COLORS[index % EXPENSE_CATEGORY_COLORS.length];
    const locale = i18n.language;
    const preciseShare = Boolean(period || readOnly);
    const percentFormatter = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: preciseShare ? 1 : 0 });
    const percentage = (amount: number, total = periodTotal) => {
        const share = total > 0 ? amount / total : 0;
        return preciseShare && share > 0 && share < 0.001
            ? t("dashboard.visual.smallShare", { percentage: percentFormatter.format(0.001) })
            : percentFormatter.format(share);
    };
    const money = (value: number) => new Intl.NumberFormat(locale, {
        style: "currency", currency: baseCurrency || "USD", ...(period ? {} : { maximumFractionDigits: 2 }),
    }).format(value);
    const totalLabel = parentName && !autoExpanded
        ? t("dashboard.visual.selectedTotal") : period?.totalLabel ?? t("dashboard.visual.expenseTotal");

    useEffect(() => {
        setHoveredCategory(null);
        setFocusedCategory(null);
        setOtherExpanded(false);
    }, [categoryMode, parentName, categoryKeys, scopeKey]);

    useEffect(() => {
        if (parentName && !autoExpanded) expenseHeading.current?.focus();
    }, [parentName, autoExpanded]);

    const returnToParents = () => {
        onReturnToParents?.();
        window.requestAnimationFrame(() => {
            const buttons = legendRef.current?.querySelectorAll<HTMLButtonElement>("[data-category-key]");
            (Array.from(buttons ?? []).find((button) => button.dataset.categoryKey === lastParentKey.current)
                ?? (lastParentKey.current == null ? buttons?.[0] : undefined))?.focus();
        });
    };

    const selectExpense = (slice: DashboardCategorySlice, returnFocusKey = slice.key) => {
        if (slice.isOther) {
            setOtherExpanded((current) => !current);
            return;
        }
        if (!parentName && categoryMode === "parent") lastParentKey.current = returnFocusKey;
        onSelectCategory?.(slice);
    };

    return (
        <section
            aria-labelledby={titleId}
            className="visual-dashboard-card visual-dashboard-expenses"
            data-qa="visual-expenses"
            onKeyDown={(event) => {
                if (event.key === "Escape" && parentName) {
                    event.preventDefault();
                    returnToParents();
                }
            }}
        >
            <div className="visual-dashboard-card__header">
                <div>
                    <h2 id={titleId} ref={expenseHeading} tabIndex={-1}>{t("dashboard.visual.expensesTitle")}</h2>
                    {parentName && !autoExpanded ? <p data-qa="visual-expense-context">{parentName}</p> : null}
                </div>
            </div>
            {categoryMode && onCategoryModeChange && <div className="visual-dashboard-category-controls">
                <SegmentedControl
                    label={<span className="visual-dashboard-sr-only">{categoryModeLabel ?? t("dashboard.visual.categoryView")}</span>}
                    onChange={(value) => onCategoryModeChange(value === "child" ? "child" : "parent")}
                    options={[
                        { key: "parent", label: t("dashboard.visual.mainCategories") },
                        { key: "child", label: t("dashboard.visual.subcategories") },
                    ]}
                    size="compact"
                    value={categoryMode}
                />
                {parentName ? (
                    <InExButton aria-label={t("dashboard.visual.backToCategories")} icon={<ChevronLeft size={15} />} kind="ghost" onClick={returnToParents} size="sm">
                        {t("dashboard.visual.allCategories")}
                    </InExButton>
                ) : null}
            </div>}
            <Spin spinning={pending} tip={t("dashboard.categories.loading")}>
                {error ? (
                    <div className="visual-dashboard-state" role="alert">{t("dashboard.categories.error")}</div>
                ) : pending ? (
                    <div className="visual-dashboard-state visual-dashboard-state--loading" />
                ) : missingRates.length > 0 || readOnly?.total === null ? unavailable(missingRates) : slices.length === 0 ? (
                    <div className="visual-dashboard-empty" role="status">
                        <div className="visual-dashboard-empty__ring" aria-hidden="true"><ArrowDown size={28} /></div>
                        <p>{period?.emptyLabel ?? t("dashboard.visual.expenseEmpty")}</p>
                    </div>
                ) : (
                    <div className="visual-dashboard-expense-layout">
                        <div className="visual-dashboard-donut">
                            <div className="visual-dashboard-donut__chart" aria-hidden="true">
                                <ResponsiveContainer width="100%" height="100%">
                                    <PieChart>
                                        <Pie
                                            data={slices}
                                            dataKey="amount"
                                            innerRadius="72%"
                                            isAnimationActive={false}
                                            nameKey="label"
                                            onClick={readOnly ? undefined : (_, index) => selectExpense(slices[index])}
                                            onMouseEnter={(_, index) => setHoveredCategory(slices[index].key)}
                                            onMouseLeave={() => setHoveredCategory(null)}
                                            outerRadius="94%"
                                            paddingAngle={!preciseShare && slices.length > 1 ? 2 : 0}
                                            startAngle={90}
                                            endAngle={90 - 360 * chartShare}
                                            stroke="var(--bg-surface)"
                                            strokeWidth={readOnly ? 0 : 2}
                                        >
                                            {slices.map((slice, index) => (
                                                <Cell
                                                    fill={color(index)}
                                                    fillOpacity={highlightedCategory && highlightedCategory !== slice.key ? 0.3 : 1}
                                                    key={slice.key}
                                                    style={{ cursor: readOnly ? undefined : "pointer", transition: "fill-opacity 160ms ease" }}
                                                />
                                            ))}
                                        </Pie>
                                    </PieChart>
                                </ResponsiveContainer>
                            </div>
                            <div className="visual-dashboard-donut__center visual-dashboard-expense-center" data-qa="visual-expense-center">
                                <span className="visual-dashboard-expense-center__label">
                                    {inspectedExpense?.label ?? totalLabel}
                                    {inspectedExpense?.participant && <small className="visual-dashboard-legend__participant"> · {inspectedExpense.participant}</small>}
                                </span>
                                <Num dataQa="visual-expense-total" currency={baseCurrency} currencySize="sm" fractionDigits={period ? "currency" : readOnly || inspectedExpense ? 2 : dashboardFractionDigits(totalExpense)} kind="neutral" locale={locale} value={inspectedExpense?.amount ?? totalExpense} />
                                <span className="visual-dashboard-expense-center__share" data-qa="visual-expense-share" aria-hidden={!inspectedExpense}>
                                    {inspectedExpense ? t("dashboard.visual.expenseShare", { percentage: percentage(inspectedExpense.amount) }) : "\u00a0"}
                                </span>
                            </div>
                        </div>
                        {readOnly ? <ReadOnlyDistributionLegend key={scopeKey} label={t("dashboard.categories.expenseSummary")}
                            slices={slices} distribution={readOnly} currency={baseCurrency} percentage={percentage} color={color} />
                        : <ol aria-label={t("dashboard.categories.expenseSummary")} className="visual-dashboard-legend" ref={legendRef}>
                            {slices.map((slice, index) => (
                                <li key={slice.key}>
                                    <button
                                        aria-expanded={slice.isOther ? otherExpanded : undefined}
                                        aria-describedby={comparison ? changeId(slice) : undefined}
                                        aria-label={t("dashboard.visual.selectCategory", {
                                            category: legendLabel(slice), percentage: percentage(slice.amount), amount: money(slice.amount),
                                        })}
                                        className={highlightedCategory === slice.key ? "is-highlighted" : undefined}
                                        data-category-key={slice.key}
                                        onBlur={() => setFocusedCategory(null)}
                                        onClick={() => selectExpense(slice)}
                                        onFocus={() => setFocusedCategory(slice.key)}
                                        onMouseEnter={() => setHoveredCategory(slice.key)}
                                        onMouseLeave={() => setHoveredCategory(null)}
                                        type="button"
                                    >
                                        <span aria-hidden="true" className="visual-dashboard-swatch" style={{ background: EXPENSE_CATEGORY_COLORS[index % EXPENSE_CATEGORY_COLORS.length] }} />
                                        <span className="visual-dashboard-legend__name">{legendLabel(slice)}</span>
                                        <strong className="visual-dashboard-legend__percentage">{percentage(slice.amount)}</strong>
                                        <span className="visual-dashboard-legend__amount"><Num currency={baseCurrency} currencySize="sm" fractionDigits={period ? "currency" : dashboardFractionDigits(slice.amount)} kind="neutral" locale={locale} value={slice.amount} /></span>
                                        {period && <span className="visual-dashboard-legend__change">{comparison?.renderChange(slice, changeId(slice))}</span>}
                                    </button>
                                    {slice.isOther && otherExpanded && slice.members ? (
                                        <ol className="visual-dashboard-legend__members">
                                            {slice.members.map((member) => (
                                                <li key={member.key}>
                                                    <button
                                                        aria-describedby={comparison ? changeId(member) : undefined}
                                                        aria-label={t("dashboard.visual.selectCategory", {
                                                            category: legendLabel(member),
                                                            percentage: percentage(member.amount),
                                                            amount: money(member.amount),
                                                        })}
                                                        data-category-member-key={member.key}
                                                        onBlur={() => setFocusedCategory(null)}
                                                        onClick={() => selectExpense(member, "other")}
                                                        onFocus={() => setFocusedCategory(member.key)}
                                                        onMouseEnter={() => setHoveredCategory(member.key)}
                                                        onMouseLeave={() => setHoveredCategory(null)}
                                                        type="button"
                                                    >
                                                        <span>{legendLabel(member)}{period ? ` · ${percentage(member.amount)}` : null}</span>
                                                        <Num currency={baseCurrency} currencySize="sm" fractionDigits={period ? "currency" : 2} kind="neutral" locale={locale} value={member.amount} />
                                                        {period && <span className="visual-dashboard-legend__change">{comparison?.renderChange(member, changeId(member))}</span>}
                                                    </button>
                                                </li>
                                            ))}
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
