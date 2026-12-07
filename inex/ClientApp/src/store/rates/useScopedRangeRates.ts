import { useEffect, useRef, useState } from "react";
import { requestCachedRatesForRange, requestRatesForRange, type ReportRateContext } from "./rates-action";
import type { ExchangeRateItem } from "./rates-slice";

const emptyRates: ExchangeRateItem[] = [];

export function useScopedRangeRates(
    enabled: boolean,
    startDate: string,
    endDate: string,
    userId: number | undefined,
    linkedUserId: number | null,
    baseCurrency: string,
    cachedOnly = false,
    reportContext?: ReportRateContext,
) {
    const [attempt, setAttempt] = useState(0);
    const [result, setResult] = useState<{ key: string; items: ExchangeRateItem[]; loading: boolean; failed?: boolean }>();
    const completedKey = useRef<string>();
    const { currency, ratePolicy } = reportContext ?? {};
    const key = `${userId}:${linkedUserId ?? "self"}:${baseCurrency}:${startDate}:${endDate}:${cachedOnly}:${currency ?? ""}:${ratePolicy ?? ""}:${attempt}`;

    useEffect(() => {
        if (!enabled || (cachedOnly && completedKey.current === key)) return;
        let active = true;
        completedKey.current = undefined;
        setResult({ key, items: emptyRates, loading: true });
        const request = cachedOnly && (currency || ratePolicy)
            ? requestCachedRatesForRange(startDate, endDate, linkedUserId, { currency, ratePolicy })
            : (cachedOnly ? requestCachedRatesForRange : requestRatesForRange)(startDate, endDate, linkedUserId);
        void request.then(
            (items) => {
                if (!active) return;
                completedKey.current = key;
                setResult({ key, items, loading: false });
            },
            () => { if (active) setResult({ key, items: emptyRates, loading: false, failed: true }); },
        );
        return () => { active = false; };
    }, [enabled, startDate, endDate, linkedUserId, key, cachedOnly, currency, ratePolicy]);

    return {
        items: enabled && result?.key === key ? result.items : emptyRates,
        loading: enabled && (result?.key !== key || result.loading),
        failed: enabled && result?.key === key && result.failed === true,
        retry: () => setAttempt((value) => value + 1),
    };
}
