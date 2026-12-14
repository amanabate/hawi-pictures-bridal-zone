import React, { useEffect, useState } from 'react';
import { AlertTriangle, Boxes, CircleSlash, PackageCheck, Send, ShoppingCart } from 'lucide-react';
import { DATA_CHANGED_EVENT, notifyDataChanged } from '@/lib/api-client';
import { Movement, qty, stockApi, StockOverview } from '@/lib/stock';
import { useAdminAuth } from '@/lib/admin-auth-context';
import { dateLabel } from '@/lib/employees';
import { cardClass, ErrorBox, goldButton, inputClass, labelClass, plainButton, Spinner } from '../employees/ui';
import { EmptyState, StatCard } from '../portal/parts';
import { StockPill } from './parts';
import type { StockTab } from './StockManagementView';

/** Stock dashboard: counted from the database each time it opens. */
export default function OverviewTab({ onNavigate, onOpenProduct }: { onNavigate: (t: StockTab) => void; onOpenProduct: (id: number) => void }) {
  const [data, setData] = useState<StockOverview | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = () => stockApi.overview().then((d) => { setData(d); setError(''); }).catch((err) => setError(err instanceof Error ? err.message : 'Could not load the dashboard.'));
    void load();
    window.addEventListener(DATA_CHANGED_EVENT, load);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, load);
  }, []);

  if (error && !data) return <ErrorBox message={error} />;
  if (!data) return <Spinner />;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Total products" value={data.totalProducts} icon={Boxes} onClick={() => onNavigate('products')} />
        <StatCard label="Available stock" value={qty(data.totalQuantity)} icon={PackageCheck} tone="emerald" hint="units in the store" onClick={() => onNavigate('products')} />
        <StatCard label="Low stock" value={data.lowStock} icon={AlertTriangle} tone="amber" hint={data.lowStockThreshold > 0 ? `${qty(data.lowStockThreshold)} or fewer left` : 'alert off'} onClick={() => onNavigate('products')} />
        <StatCard label="Out of stock" value={data.outOfStock} icon={CircleSlash} tone="zinc" onClick={() => onNavigate('products')} />
      </div>

      {data.lowProducts.length > 0 && (
        <section className={`${cardClass} p-4 space-y-2`}>
          <h2 className="font-serif font-bold text-lg text-[var(--text)]">Needs buying</h2>
          <ul className="flex flex-wrap gap-2">
            {data.lowProducts.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => onOpenProduct(p.id)} className="flex items-center gap-2 px-3 py-2 rounded-xl border border-[var(--border)] text-xs hover:border-[var(--gold)]/50">
                  <span className="font-semibold text-[var(--text)]">{p.name}</span>
                  <span className="font-mono tabular-nums">{qty(p.quantity)} {p.amountUnit}</span>
                  <StockPill status={p.stockStatus} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <RecentList title="Recent purchases" icon={ShoppingCart} rows={data.recentPurchases} empty="No purchases yet." who={(m) => m.user}
          onAll={() => onNavigate('purchases')} onOpenProduct={onOpenProduct} />
        <RecentList title="Recent distributions" icon={Send} rows={data.recentDistributions} empty="Nothing given to employees yet." who={(m) => m.employee}
          onAll={() => onNavigate('distribution')} onOpenProduct={onOpenProduct} />
      </div>

      <LowStockSetting value={data.lowStockThreshold} />
    </div>
  );
}

function RecentList({ title, icon, rows, empty, who, onAll, onOpenProduct }: {
  title: string; icon: React.ElementType; rows: Movement[]; empty: string; who: (m: Movement) => string | null; onAll: () => void; onOpenProduct: (id: number) => void;
}) {
  return (
    <section className={`${cardClass} overflow-hidden`}>
      <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between">
        <h2 className="font-serif font-bold text-lg text-[var(--text)]">{title}</h2>
        <button type="button" className={plainButton} onClick={onAll}>See all</button>
      </div>
      {rows.length === 0 ? <EmptyState icon={icon} title={empty} /> : (
        <ul className="divide-y divide-[var(--border)] text-xs">
          {rows.map((m) => (
            <li key={m.id} className="px-4 py-2.5 flex items-center gap-3">
              <span className="text-[var(--text-muted)] w-24 shrink-0">{dateLabel(m.movementDate ?? m.createdAt)}</span>
              <button type="button" className="font-semibold text-[var(--text)] hover:text-[var(--gold-text)] text-left flex-1 min-w-0 truncate" onClick={() => onOpenProduct(m.product.id)}>{m.product.name}</button>
              <span className="font-mono tabular-nums">{qty(Math.abs(m.quantityChange))} {m.product.amountUnit}</span>
              <span className="text-[var(--text-muted)] w-28 truncate text-right">{who(m) ?? '—'}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Stock Settings: the low-stock level for every product. The owner changes it; stock managers see it. */
function LowStockSetting({ value }: { value: number }) {
  const { user } = useAdminAuth();
  const isOwner = user?.role === 'Studio Owner';
  const [draft, setDraft] = useState(String(value));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage('');
    setError('');
    const n = Number(draft);
    if (draft === '' || !(n >= 0)) return setError('Enter 0 or more.');
    setSaving(true);
    try {
      const saved = await stockApi.saveSettings({ lowStockThreshold: n });
      setMessage(saved.lowStockThreshold > 0 ? `Saved. You get an alert when a product has ${qty(saved.lowStockThreshold)} or fewer left.` : 'Saved. Low-stock alerts are off.');
      notifyDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={`${cardClass} p-4 space-y-2`}>
      <h2 className="font-serif font-bold text-[var(--text)]">Stock settings</h2>
      {isOwner ? (
        <form onSubmit={save} className="flex flex-wrap items-end gap-2">
          <div>
            <label className={labelClass} htmlFor="low-level">Low-stock alert when this many or fewer are left</label>
            <input id="low-level" type="number" min={0} step="any" className={`${inputClass} w-32 font-mono`} value={draft} onChange={(e) => setDraft(e.target.value)} />
          </div>
          <button type="submit" className={goldButton} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </form>
      ) : (
        <p className="text-xs text-[var(--text-muted)]">Low-stock alert at {value > 0 ? `${qty(value)} or fewer` : 'off'} (set by the owner).</p>
      )}
      <p className="text-[11px] text-[var(--text-muted)]">0 turns the alert off. Each product alerts once when it gets low and once when it runs out.</p>
      {message && <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">{message}</p>}
      <ErrorBox message={error} />
    </section>
  );
}
