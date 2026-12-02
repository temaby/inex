import { Fragment, type ReactElement, type ReactNode } from "react";
import type { DashboardFlow } from "./dashboard-utils";
import "./visual-dashboard.css";

interface IncomeExpenseComparisonProps {
    income: number;
    expense: number;
    renderRow?: (flow: DashboardFlow, bar: ReactElement) => ReactNode;
}

export const IncomeExpenseComparison = ({ income, expense, renderRow }: IncomeExpenseComparisonProps) => {
    const flows = {
        income: Number.isFinite(income) ? Math.max(income, 0) : 0,
        expense: Number.isFinite(expense) ? Math.max(expense, 0) : 0,
    };
    const maximum = Math.max(flows.income, flows.expense);

    return (
        <>
            {(["income", "expense"] as const).map((flow) => {
                const width = maximum > 0 ? flows[flow] / maximum * 100 : 0;
                const bar = (
                    <span aria-hidden="true" className={"visual-dashboard-flow__track visual-dashboard-flow__track--" + flow}>
                        <span data-qa="visual-flow-bar" style={{ width: width + "%" }} />
                    </span>
                );

                return <Fragment key={flow}>{renderRow ? renderRow(flow, bar) : bar}</Fragment>;
            })}
        </>
    );
};
