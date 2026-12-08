import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { InExButton, Num } from "../../components/primitives";
import type { DashboardCategorySlice } from "./dashboard-utils";

export default function ReadOnlyDistributionLegend({
    label, slices, currency, percentage, color, limit,
}: {
    label: string;
    slices: DashboardCategorySlice[];
    currency: string;
    percentage: (amount: number) => string;
    color: (index: number) => string;
    limit?: number;
}) {
    const { t, i18n } = useTranslation();
    const id = useId();
    const [expanded, setExpanded] = useState(false);
    const collapsible = limit !== undefined && slices.length > limit;
    const visibleSlices = collapsible && !expanded ? slices.slice(0, limit) : slices;

    return <div className="visual-dashboard-readonly-breakdown">
        <ol aria-label={label} className="visual-dashboard-legend visual-dashboard-legend--readonly" id={id}>
            {visibleSlices.map((slice, index) => <li data-distribution-key={slice.key} key={slice.key}>
                <span aria-hidden="true" className="visual-dashboard-swatch" style={{ background: color(index) }} />
                <span className="visual-dashboard-legend__name">{slice.label}{slice.participant && (
                    <small className="visual-dashboard-legend__participant"> · {slice.participant}</small>
                )}</span>
                <span className="visual-dashboard-legend__percentage">{percentage(slice.amount)}</span>
                <span className="visual-dashboard-legend__amount">
                    <Num currency={currency} currencySize="sm" fractionDigits={2} kind="neutral" locale={i18n.language} value={slice.amount} wrap />
                </span>
            </li>)}
        </ol>
        {collapsible && <InExButton aria-controls={id} aria-expanded={expanded} data-qa="distribution-expand"
            kind="link" onClick={() => setExpanded(!expanded)} size="sm">
            {t(expanded ? "dashboard.family.showFewerCategories" : "dashboard.family.showAllCategories", { count: slices.length })}
        </InExButton>}
    </div>;
}
