import { useTranslation } from "react-i18next";
import { Num } from "../../components/primitives";
import type { DashboardFlow } from "../Dashboard/dashboard-utils";
import { getOverviewChangeTone } from "./financial-overview-comparison";

export default function OverviewChange({ change, currency, metric, pending }: {
    change?: number;
    currency: string;
    metric: DashboardFlow | "result";
    pending?: boolean;
}) {
    const { t, i18n } = useTranslation();
    if (pending || change === undefined || !Number.isFinite(change) || change === 0) {
        const status = pending ? "comparisonLoading" : change === 0 ? "comparisonUnchanged" : "comparisonUnavailable";
        return <span className="overview-change">{t(`reports.overview.${status}`)}</span>;
    }

    const increased = change > 0;
    const tone = getOverviewChangeTone(change, metric);
    return (
        <span className="overview-change" data-tone={tone}>
            <span aria-hidden="true">{increased ? "↑" : "↓"}</span>
            <Num accessibleLabel={t(increased ? "reports.overview.increasedBy" : "reports.overview.decreasedBy")}
                value={Math.abs(change)} currency={currency} currencySize="sm" fractionDigits="currency"
                locale={i18n.language} kind={tone} signage="color-only" wrap />
        </span>
    );
}
