import { useCallback, useEffect, useState } from 'react';
import { DATA_CHANGED_EVENT } from '@/lib/api-client';
import { StockMeta, stockApi } from '@/lib/stock';

/** Categories, units, suppliers, employees and usage reasons for the forms; reloads after saves. */
export function useStockMeta() {
  const [meta, setMeta] = useState<StockMeta | null>(null);
  const load = useCallback(() => stockApi.meta().then(setMeta).catch(() => undefined), []);
  useEffect(() => {
    void load();
    window.addEventListener(DATA_CHANGED_EVENT, load);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, load);
  }, [load]);
  return { meta, reload: load };
}

export const tabButton = (active: boolean) =>
  `px-3 py-1.5 rounded-lg text-xs font-semibold ${active ? 'bg-[var(--gold)] text-black' : 'text-[var(--text-muted)] hover:text-[var(--text)]'}`;
