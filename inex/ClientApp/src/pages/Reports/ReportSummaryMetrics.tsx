import type { CSSProperties, ReactNode } from "react";
import "./report-summary.css";

interface SummaryMetric {
    key?: string;
    label: string;
    value: ReactNode;
    highlight?: boolean;
    tone?: string;
    amountWidth?: number;
    detail?: ReactNode;
}

export function ReportSummaryAmount({ amount, currency }: { amount: string; currency: string }) {
    return (
        <span className="report-summary__amount">
            <span>{amount}</span>
            {currency && <> <small>{currency}</small></>}
        </span>
    );
}

export default function ReportSummaryMetrics({ metrics, reserveDetails }: {
    metrics: SummaryMetric[];
    reserveDetails?: boolean;
}) {
    return (
        <dl className={reserveDetails ? "report-summary__metrics report-summary__metrics--with-details" : "report-summary__metrics"}
            style={{ "--metric-count": metrics.length } as CSSProperties}>
            {metrics.map(({ key, label, value, highlight, tone, amountWidth, detail }) => (
                <div key={key ?? label} className={highlight ? "report-summary__highlight" : undefined}>
                    <dt>{label}</dt>
                    <dd
                        data-tone={tone}
                        style={amountWidth === undefined ? undefined : { "--amount-width": amountWidth } as CSSProperties}
                    >
                        {value}
                    </dd>
                    {(detail != null || reserveDetails) && <dd className="report-summary__detail" aria-hidden={detail == null || undefined}>{detail}</dd>}
                </div>
            ))}
        </dl>
    );
}
