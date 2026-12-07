using System;
using System.Linq.Expressions;
using inex.Data.Models;

namespace inex.Services.Helpers;

internal static class PersonalCashFlow
{
    private const string InternalTransferCode = "internal-transfer";

    public static bool IsInternalTransfer(bool isSystem, string? systemCode) =>
        isSystem && systemCode == InternalTransferCode;

    public static bool Includes(bool isSystem, string? systemCode, decimal amount, InternalTransferAccountingMode mode) =>
        !isSystem || (mode == InternalTransferAccountingMode.IncomeAndExpense && amount != 0
            && IsInternalTransfer(isSystem, systemCode));

    public static Expression<Func<Transaction, bool>> Predicate(InternalTransferAccountingMode mode) =>
        mode == InternalTransferAccountingMode.Separate
            ? transaction => !transaction.Category.IsSystem
            : transaction => !transaction.Category.IsSystem ||
                (transaction.Category.SystemCode == InternalTransferCode && transaction.Value != 0);
}
