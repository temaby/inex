import { useTranslation } from "react-i18next";
import { Num } from "../../components/primitives";
import { createFixedAmountFormatter, getCurrencyFractionDigits } from "../../utils/formatAmount";
import type { DashboardFlow } from "../Dashboard/dashboard-utils";
import { getOverviewChangeTone } from "./financial-overview-comparison";

export default function OverviewChange({ change, currency, metric, pending, compact, descriptionId }: {
    change?: number;
    currency: string;
    metric: DashboardFlow | "result";
    pending?: boolean;
    compact?: boolean;
    descriptionId?: string;
}) {
    const { t, i18n } = useTranslation();
    if (pending || change === undefined || !Number.isFinite(change) || (change === 0 && !compact)) {
        const status = pending ? "comparisonLoading" : change === 0 ? "comparisonUnchanged" : "comparisonUnavailable";
        const label = t(`reports.overview.${status}`);
        return compact
            ? <span id={descriptionId} className="overview-change" role="img" aria-label={label}>
                {pending ? "…" : t("reports.overview.unavailable")}
            </span>
            : <span className="overview-change">{label}</span>;
    }

    const direction = change > 0 ? "↑" : change < 0 ? "↓" : null;
    const labelKey = change > 0 ? "increasedBy" : change < 0 ? "decreasedBy" : "comparisonUnchanged";
    const label = t(`reports.overview.${labelKey}`);
    const tone = getOverviewChangeTone(change, metric);
    const absolute = Math.abs(change);
    return (
        <span className="overview-change" data-tone={tone}>
            {direction && <span aria-hidden="true">{direction}</span>}
            {descriptionId && <span id={descriptionId} className="visual-dashboard-sr-only">
                {`${label}: ${createFixedAmountFormatter(i18n.language, getCurrencyFractionDigits(currency)).format(absolute)} ${currency}`}
            </span>}
            <Num accessibleLabel={label}
                value={absolute} currency={currency} currencySize="sm" fractionDigits="currency"
                locale={i18n.language} kind={tone} signage="color-only" wrap />
        </span>
    );
}
