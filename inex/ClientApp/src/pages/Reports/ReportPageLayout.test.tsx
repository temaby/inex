import { render, screen, within } from "@testing-library/react";
import type { AppShellProps } from "../../layouts/BasicPage";
import ReportPageLayout from "./ReportPageLayout";
import ReportSummaryMetrics from "./ReportSummaryMetrics";

vi.mock("../../layouts/BasicPage", () => ({
    default: ({ title, extra, children }: AppShellProps) => (
        <>
            <header><h1>{title}</h1>{extra}</header>
            <main>{children}</main>
        </>
    ),
}));

describe("ReportPageLayout", () => {
    it.each([
        ["Financial Overview", "Date range", 3],
        ["Category Report", "Month", 3],
        ["Budget Control", "Month", 8],
        ["Cash Flow", "Year", 3],
        ["Report without period controls", null, 3],
    ])("renders %s with its own controls and metrics", (title, control, count) => {
        const metrics = Array.from({ length: count }, (_, index) => ({ label: `Metric ${index}`, value: index }));
        render(
            <ReportPageLayout title={title} controls={control && <button>{control}</button>} back={<a href="/reports">All reports</a>}>
                <section aria-label="Summary"><ReportSummaryMetrics metrics={metrics} /></section>
                <div>Report content</div>
            </ReportPageLayout>,
        );

        const header = within(screen.getByRole("banner"));
        expect(header.getByRole("heading", { name: title })).toBeVisible();
        const back = header.getByRole("link", { name: "All reports" });
        expect(back).toHaveAttribute("href", "/reports");
        if (control) {
            expect(header.getByRole("button", { name: control }).nextElementSibling).toBe(back);
        } else {
            expect(header.queryByRole("button")).not.toBeInTheDocument();
        }
        const main = within(screen.getByRole("main"));
        expect(within(main.getByRole("region", { name: "Summary" })).getAllByRole("term")).toHaveLength(count);
        expect(main.getByText("Report content")).toBeVisible();
    });
});
