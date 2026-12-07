import type { ReactNode } from "react";
import BasicPage from "../../layouts/BasicPage";

export default function ReportPageLayout({ title, controls, back, children }: {
    title: string;
    controls?: ReactNode;
    back: ReactNode;
    children: ReactNode;
}) {
    return (
        <BasicPage frame="analytics" title={title} headerClassName="report-page-header" extra={
            <div className="report-header-actions">
                {controls}
                {back}
            </div>
        }>
            <div className="reports-route">{children}</div>
        </BasicPage>
    );
}
