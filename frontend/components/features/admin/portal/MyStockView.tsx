import React, { useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Package } from 'lucide-react';
import { DATA_CHANGED_EVENT } from '@/lib/api-client';
import { MyStock, myStockApi, qty } from '@/lib/stock';
import { dateLabel } from '@/lib/employees';
import { cardClass, ErrorBox, Spinner } from '../employees/ui';
import { EmptyState } from './parts';

type MyStockTab = 'current' | 'history';

/**
 * My Stock: the products the stock team gave me, what I returned, and what I hold now.
 * Read-only: no prices, no store inventory, nobody else's records.
 */
export default function MyStockView() {
  const [data, setData] = useState<MyStock | null>(null);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState<MyStockTab>('current');

  useEffect(() => {
    const load = () => myStockApi.get().then((d) => { setData(d); setError(''); }).catch((err) => setError(err instanceof Error ? err.message : 'Could not load your stock.'));
    void load();
    window.addEventListener(DATA_CHANGED_EVENT, load);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, load);
  }, []);

  if (error && !data) return <ErrorBox message={error} />;
  if (!data) return <Spinner />;

  const holding = data.holdings.filter((h) => h.held > 0);

  const tabButtonClass = (tab: MyStockTab) =>
    `px-4 py-2.5 text-sm font-medium transition-colors border-b-2 ${
      activeTab === tab
        ? 'border-[var(--gold)] text-[var(--gold-text)]'
        : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--border)]'
    }`;

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Top Navigation Bar */}
      <div className={`${cardClass} overflow-hidden`}>
        <nav className="flex border-b border-[var(--border)]" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'current'}
            aria-controls="current-panel"
            className={tabButtonClass('current')}
            onClick={() => setActiveTab('current')}
          >
            Products I have now
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            aria-controls="history-panel"
            className={tabButtonClass('history')}
            onClick={() => setActiveTab('history')}
          >
            History
          </button>
        </nav>

        {/* Current Products Tab */}
        {activeTab === 'current' && (
          <div id="current-panel" role="tabpanel" aria-labelledby="current-tab">
            <div className="px-4 py-3 border-b border-[var(--border)]">
              <p className="text-xs text-[var(--text-muted)]">Given to you by the stock team. When you hand something back, the stock team records the return.</p>
            </div>
            {holding.length === 0 ? (
              <EmptyState icon={Package} title="You are not holding any products" hint="Products the stock team gives you will appear here." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                    <tr>
                      <th className="text-left py-2.5 px-4">Product</th>
                      <th className="text-right py-2.5 px-4">Received</th>
                      <th className="text-right py-2.5 px-4">Returned</th>
                      <th className="text-right py-2.5 px-4">I have now</th>
                      <th className="text-left py-2.5 px-4">Last given</th>
                      <th className="text-left py-2.5 px-4">For</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {holding.map((h) => (
                      <tr key={h.productId}>
                        <td className="py-2.5 px-4 font-semibold">{h.product}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">{qty(h.received)}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">{qty(h.returned)}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-[var(--text)]">{qty(h.held)} <span className="font-sans font-normal text-[var(--text-muted)]">{h.amountUnit}</span></td>
                        <td className="py-2.5 px-4 whitespace-nowrap">{dateLabel(h.lastGiven)}</td>
                        <td className="py-2.5 px-4">{h.customer ?? '—'}{h.booking && <div className="font-mono text-[var(--text-muted)]">{h.booking}</div>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* History Tab */}
        {activeTab === 'history' && (
          <div id="history-panel" role="tabpanel" aria-labelledby="history-tab">
            {data.history.length === 0 ? (
              <EmptyState icon={Package} title="Nothing yet" />
            ) : (
              <ul className="divide-y divide-[var(--border)] text-xs">
                {data.history.map((r, i) => (
                  <li key={i} className="px-4 py-3 flex items-start gap-3">
                    {r.type === 'received'
                      ? <ArrowDownLeft className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                      : <ArrowUpRight className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" aria-hidden="true" />}
                    <div className="flex-1 min-w-0">
                      <p className="text-[var(--text)]">
                        <strong>{r.type === 'received' ? 'Received' : 'Returned'}</strong> {qty(r.quantity)} {r.amountUnit} {r.product}
                        {r.customer && <> for <strong>{r.customer}</strong></>}
                        {r.booking && <span className="font-mono text-[var(--text-muted)]"> · {r.booking}</span>}
                      </p>
                      {r.note && <p className="text-[var(--text-muted)] mt-0.5">{r.note}</p>}
                    </div>
                    <span className="text-[var(--text-muted)] whitespace-nowrap">{dateLabel(r.date)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
