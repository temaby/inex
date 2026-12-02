import { render } from "@testing-library/react";
import { IncomeExpenseComparison } from "./IncomeExpenseComparison";

describe("income and expense comparison bars", () => {
    it.each([
        [100, 25, 100, 25],
        [25, 100, 25, 100],
        [40, 40, 100, 100],
        [0, 40, 0, 100],
        [40, 0, 100, 0],
        [0, 0, 0, 0],
        [0.01, 100_000, 0.00001, 100],
        [-10, 40, 0, 100],
        [40, Number.NaN, 100, 0],
    ])("scales %s income and %s expenses on the same axis", (income, expense, incomeWidth, expenseWidth) => {
        const { container } = render(<IncomeExpenseComparison income={income} expense={expense} />);
        const widths = [...container.querySelectorAll<HTMLElement>('[data-qa="visual-flow-bar"]')]
            .map((bar) => Number.parseFloat(bar.style.width));
        expect(widths).toHaveLength(2);
        expect(widths[0]).toBeCloseTo(incomeWidth, 8);
        expect(widths[1]).toBeCloseTo(expenseWidth, 8);
    });
});
