import dayjs from "dayjs";
import { useScopedRangeRates } from "../../store/rates/useScopedRangeRates";

// A historical report must never replace the rates used to value today's wallets.
export const useCurrentBalanceRates = (
    enabled: boolean,
    currentMonth: string,
    userId: number | undefined,
    linkedUserId: number | null,
    baseCurrency: string,
) => useScopedRangeRates(
    enabled, `${currentMonth}-01`, dayjs(`${currentMonth}-01`).endOf("month").format("YYYY-MM-DD"),
    userId, linkedUserId, baseCurrency,
);
