import { useId, useState } from "react";
import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Num } from "../../components/primitives";
import type { ReadOnlyCategoryDistribution } from "./category-distribution";
import type { DashboardCategorySlice } from "./dashboard-utils";

interface LegendPresentation {
    currency: string;
    percentage: (amount: number, total?: number) => string;
    distribution: ReadOnlyCategoryDistribution;
}

function LegendAmount({ currency, value }: { currency: string; value: number }) {
    const { i18n } = useTranslation();
    return <span className="visual-dashboard-legend__amount">
        <Num currency={currency} currencySize="sm" fractionDigits={2} kind="neutral" locale={i18n.language} value={value} wrap />
    </span>;
}

function CategoryRow({ slice, color, currency, percentage, distribution }: LegendPresentation & {
    slice: DashboardCategorySlice;
    color: string;
}) {
    const { t } = useTranslation();
    const id = useId();
    const [expanded, setExpanded] = useState(false);
    const contributions = distribution.contributions.get(slice.key) ?? [];
    return <li data-distribution-key={slice.key}>
        <button type="button" className="family-category-row" aria-expanded={expanded} aria-controls={id}
            onClick={() => setExpanded((open) => !open)}>
            <span className="family-category-row__markers" aria-hidden="true">
                <ChevronRight size={13} />
                <span className="visual-dashboard-swatch" style={{ background: color }} />
            </span>
            <span className="visual-dashboard-legend__name">{slice.label}</span>
            <span className="visual-dashboard-legend__percentage">{percentage(slice.amount)}</span>
            <LegendAmount currency={currency} value={slice.amount} />
        </button>
        <div className="family-category-details" id={id} hidden={!expanded}>
            {expanded && (slice.members ? <ol aria-label={slice.label} className="family-category-members">
                {slice.members.map((member) => <CategoryRow key={member.key} slice={member} color={member.color ?? color}
                    currency={currency} percentage={percentage} distribution={distribution} />)}
            </ol> : <ul aria-label={t("dashboard.family.categoryContributions")} className="family-category-contributions">
                {contributions.map((contribution) => <li key={contribution.userId}>
                    <span className="family-category-contribution__name">{distribution.participantNames.get(contribution.userId)}</span>
                    <span className="visual-dashboard-legend__percentage">{percentage(contribution.amount, slice.amount)}</span>
                    <LegendAmount currency={currency} value={contribution.amount} />
                    {contribution.sourceCategories && <ul className="family-category-sources">
                        {contribution.sourceCategories.map((source) => <li key={source.categoryId}>
                            <span className="family-category-source__path">{source.path}</span>
                            <LegendAmount currency={currency} value={source.amount} />
                        </li>)}
                    </ul>}
                </li>)}
            </ul>)}
        </div>
    </li>;
}

export default function ReadOnlyDistributionLegend({ label, slices, color, ...presentation }: LegendPresentation & {
    label: string;
    slices: DashboardCategorySlice[];
    color: (index: number) => string;
}) {
    return <ol aria-label={label} className="visual-dashboard-legend visual-dashboard-legend--readonly">
        {slices.map((slice, index) => <CategoryRow key={slice.key} slice={slice} color={color(index)} {...presentation} />)}
    </ol>;
}
