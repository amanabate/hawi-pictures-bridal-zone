import React, { useEffect, useState } from 'react';
import { AlertTriangle, Boxes, CalendarClock, CircleSlash, ClipboardList, Coins, PackageMinus, ShoppingCart } from 'lucide-react';
import { DATA_CHANGED_EVENT } from '@/lib/api-client';
import { qty, stockApi, StockOverview } from '@/lib/stock';
import { birr, dateLabel, monthLabel } from '@/lib/employees';
import { cardClass, ErrorBox, plainButton, Spinner } from '../employees/ui';
import { EmptyState, StatCard } from '../portal/parts';
import { MovementPill, QtyChange } from './parts';
import type { StockTab } from './StockManagementView';

const ALERT_LABEL = { low_stock: 'Low stock', out_of_stock: 'Out of stock', expiring: 'Expiring soon', expired: 'Expired' } as const;

/** Stock dashboard: every figure is counted from the database when the page opens. */
export default function OverviewTab({ onNavigate, onOpenProduct }: { onNavigate: (t: StockTab) => void; onOpenProduct: (id: number) => void }) {
  const [data, setData] = useState<StockOverview | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = () => stockApi.overview().then((d) => { setData(d); setError(''); }).catch((err) => setError(err instanceof Error ? err.message : 'Could not load the overview.'));
    void load();
    window.addEventListener(DATA_CHANGED_EVENT, load);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, load);
  }, []);

  if (error && !data) return <ErrorBox message={error} />;
  if (!data) return <Spinner />;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Products" value={data.totalProducts} icon={Boxes} hint={data.inactiveProducts ? `${data.inactiveProducts} deactivated` : 'active products'} onClick={() => onNavigate('products')} />
        <StatCard label="Units in stock" value={qty(data.totalQuantity)} icon={Boxes} tone="sky" hint="all active products" />
        <StatCard label="Inventory value" value={birr(data.inventoryValue)} icon={Coins} tone="emerald" hint="on hand × latest cost" onClick={() => onNavigate('reports')} />
        <StatCard label="Low stock" value={data.lowStock} icon={AlertTriangle} tone="amber" hint="at or below minimum" onClick={() => onNavigate('products')} />
        <StatCard label="Out of stock" value={data.outOfStock} icon={CircleSlash} tone="zinc" onClick={() => onNavigate('products')} />
        <StatCard label="Expiring" value={data.expiring} icon={CalendarClock} tone="amber" hint={`within ${data.expiryAlertDays} days or expired`} onClick={() => onNavigate('reports')} />
        <StatCard label={`Purchases · ${monthLabel(data.month)}`} value={birr(data.purchasesThisMonth.total)} icon={ShoppingCart} hint={`${data.purchasesThisMonth.count} purchase${data.purchasesThisMonth.count === 1 ? '' : 's'}`} onClick={() => onNavigate('purchases')} />
        <StatCard label={`Consumption · ${monthLabel(data.month)}`} value={birr(data.consumptionThisMonth.value)} icon={PackageMinus} tone="sky" hint={`${data.consumptionThisMonth.count} usage line${data.consumptionThisMonth.count === 1 ? '' : 's'} (at cost)`} onClick={() => onNavigate('usage')} />
      </div>

      {data.pendingUsageReports > 0 && (
        <button type="button" onClick={() => onNavigate('usage')} className="w-full text-left p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-2">
          <ClipboardList className="w-4 h-4" /> {data.pendingUsageReports} usage report{data.pendingUsageReports === 1 ? '' : 's'} from employees waiting for your approval
        </button>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <section className={`${cardClass} p-4 sm:p-5 space-y-3 lg:col-span-2`}>
          <h2 className="font-serif font-bold text-lg text-[var(--text)]">Stock alerts</h2>
          {data.alerts.length === 0 ? (
            <EmptyState icon={AlertTriangle} title="No open alerts" hint="Low, out-of-stock, expiring and expired products appear here." />
          ) : (
            <ul className="space-y-2">
              {data.alerts.map((a) => (
                <li key={a.id}>
                  <button type="button" onClick={() => onOpenProduct(a.product.id)} className={`w-full text-left p-3 rounded-xl border text-xs ${a.type === 'out_of_stock' || a.type === 'expired' ? 'border-red-500/30 bg-red-500/5' : 'border-amber-500/30 bg-amber-500/5'} hover:border-[var(--gold)]/50`}>
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">{ALERT_LABEL[a.type]}</span>
                    <span className="block text-[var(--text)] mt-0.5">{a.message}</span>
                    <span className="block text-[10px] text-[var(--text-muted)] mt-1">{dateLabel(a.createdAt, true)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={`${cardClass} overflow-hidden lg:col-span-3`}>
          <div className="px-4 sm:px-5 py-3 border-b border-[var(--border)] flex items-center justify-between">
            <h2 className="font-serif font-bold text-lg text-[var(--text)]">Recent stock movements</h2>
            <button type="button" className={plainButton} onClick={() => onNavigate('history')}>Full history</button>
          </div>
          {data.recentMovements.length === 0 ? (
            <EmptyState icon={Boxes} title="No stock movements yet" hint="Add products, record purchases and usage to see them here." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <tbody className="divide-y divide-[var(--border)]">
                  {data.recentMovements.map((m) => (
                    <tr key={m.id}>
                      <td className="py-2.5 px-4 whitespace-nowrap text-[var(--text-muted)]">{dateLabel(m.createdAt, true)}</td>
                      <td className="py-2.5 px-4">
                        <button type="button" className="font-semibold text-[var(--text)] hover:text-[var(--gold-text)]" onClick={() => onOpenProduct(m.product.id)}>{m.product.name}</button>
                      </td>
                      <td className="py-2.5 px-4"><MovementPill type={m.type} /></td>
                      <td className="py-2.5 px-4 text-right"><QtyChange value={m.quantityChange} /></td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{qty(m.quantityAfter)} {m.product.unit}</td>
                      <td className="py-2.5 px-4 text-[var(--text-muted)]">{m.employee ?? m.user}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
