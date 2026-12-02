import { useEffect, useRef, useState } from "react";
import { requestCachedRatesForRange, requestRatesForRange } from "./rates-action";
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
) {
    const [attempt, setAttempt] = useState(0);
    const [result, setResult] = useState<{ key: string; items: ExchangeRateItem[]; loading: boolean }>();
    const completedKey = useRef<string>();
    const key = `${userId}:${linkedUserId ?? "self"}:${baseCurrency}:${startDate}:${endDate}:${cachedOnly}:${attempt}`;

    useEffect(() => {
        if (!enabled || (cachedOnly && completedKey.current === key)) return;
        let active = true;
        completedKey.current = undefined;
        setResult({ key, items: emptyRates, loading: true });
        const request = cachedOnly ? requestCachedRatesForRange : requestRatesForRange;
        void request(startDate, endDate, linkedUserId).then(
            (items) => {
                if (!active) return;
                completedKey.current = key;
                setResult({ key, items, loading: false });
            },
            () => { if (active) setResult({ key, items: emptyRates, loading: false }); },
        );
        return () => { active = false; };
    }, [enabled, startDate, endDate, linkedUserId, key, cachedOnly]);

    return {
        items: enabled && result?.key === key ? result.items : emptyRates,
        loading: enabled && (result?.key !== key || result.loading),
        retry: () => setAttempt((value) => value + 1),
    };
}
