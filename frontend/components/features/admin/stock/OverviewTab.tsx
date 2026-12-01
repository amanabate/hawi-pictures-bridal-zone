import React, { useEffect, useState } from 'react';
import { AlertTriangle, BellRing, Boxes, CalendarClock, CircleSlash, ClipboardList, Coins, PackageMinus, ShoppingCart } from 'lucide-react';
import { DATA_CHANGED_EVENT, notifyDataChanged } from '@/lib/api-client';
import { Product, qty, stockApi, StockOverview } from '@/lib/stock';
import { useAdminAuth } from '@/lib/admin-auth-context';
import { birr, dateLabel, monthLabel } from '@/lib/employees';
import { cardClass, Dialog, ErrorBox, goldButton, inputClass, labelClass, plainButton, Spinner } from '../employees/ui';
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
        <StatCard label="Low stock" value={data.lowStock} icon={AlertTriangle} tone="amber" hint={data.lowStockThreshold > 0 ? `${qty(data.lowStockThreshold)} or fewer left` : 'alerts off'} onClick={() => onNavigate('products')} />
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
            <EmptyState icon={Boxes} title="No stock movements yet" hint="Add products in Categories, then record purchases and usage to see them here." />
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
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{qty(m.quantityAfter)} {m.product.amountUnit}</td>
                      <td className="py-2.5 px-4 text-[var(--text-muted)]">{m.employee ?? m.user}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
      <AlertSettings low={data.lowStockThreshold} days={data.expiryAlertDays} />
    </div>
  );
}

/**
 * Alert levels. The owner sets the studio-wide low-stock level, the expiry warning, and (in "Product levels")
 * a product's own level; stock managers see them read-only.
 */
function AlertSettings({ low, days }: { low: number; days: number }) {
  const { user } = useAdminAuth();
  const isOwner = user?.role === 'Studio Owner';
  const [lowDraft, setLowDraft] = useState(String(low));
  const [daysDraft, setDaysDraft] = useState(String(days));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [levels, setLevels] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage('');
    setError('');
    const l = Number(lowDraft);
    const d = Number(daysDraft);
    if (lowDraft === '' || !(l >= 0)) return setError('The low-stock level must be 0 or more.');
    if (!(Number.isInteger(d) && d >= 1 && d <= 365)) return setError('Expiry warnings: 1 to 365 days.');
    setSaving(true);
    try {
      const saved = await stockApi.saveSettings({ lowStockThreshold: l, expiryAlertDays: d });
      setMessage(saved.lowStockThreshold > 0 ? `Saved. Products with ${qty(saved.lowStockThreshold)} or fewer left count as low (unless they have their own level).` : 'Saved. The studio-wide low-stock alert is off.');
      notifyDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  if (!isOwner) {
    return (
      <section className={`${cardClass} p-4 sm:p-5 space-y-1`}>
        <h2 className="font-serif font-bold text-lg text-[var(--text)] flex items-center gap-2"><BellRing className="w-4 h-4 text-[var(--gold)]" /> Alert levels</h2>
        <p className="text-xs text-[var(--text-muted)]">
          {low > 0 ? `Low stock at ${qty(low)} or fewer` : 'Studio-wide low-stock alert off'} (some products have their own level) · expiry warnings {days} days ahead.
          Set by the studio owner. You and the owner are notified once when a product becomes low or runs out.
        </p>
      </section>
    );
  }

  return (
    <form onSubmit={save} className={`${cardClass} p-4 sm:p-5 space-y-3`}>
      <h2 className="font-serif font-bold text-lg text-[var(--text)] flex items-center gap-2"><BellRing className="w-4 h-4 text-[var(--gold)]" /> Alert settings</h2>
      <p className="text-xs text-[var(--text-muted)]">You and the stock managers are notified once when a product becomes low, runs out, or nears its expiry date.</p>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className={labelClass} htmlFor="al-low">Studio-wide low stock at (0 = off)</label>
          <input id="al-low" type="number" min={0} step="any" className={`${inputClass} w-44 font-mono`} value={lowDraft} onChange={(e) => setLowDraft(e.target.value)} />
        </div>
        <div>
          <label className={labelClass} htmlFor="al-days">Warn before expiry (days)</label>
          <input id="al-days" type="number" min={1} max={365} className={`${inputClass} w-44 font-mono`} value={daysDraft} onChange={(e) => setDaysDraft(e.target.value)} />
        </div>
        <button type="submit" className={goldButton} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        <button type="button" className={plainButton} onClick={() => setLevels(true)}>Product levels</button>
      </div>
      {message && <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">{message}</p>}
      <ErrorBox message={error} />
      {levels && <ProductLevelsDialog studioLevel={low} onClose={() => setLevels(false)} />}
    </form>
  );
}

/** Owner: each product's own low-stock level (blank = studio-wide level, 0 = never warn). */
function ProductLevelsDialog({ studioLevel, onClose }: { studioLevel: number; onClose: () => void }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Product[] | null>(null);
  const [lastPage, setLastPage] = useState(1);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [savingId, setSavingId] = useState<number | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    const t = window.setTimeout(() => {
      stockApi.products({ search: search.trim(), status: 'active', page, perPage: 25 })
        .then((r) => { if (alive) { setRows(r.data); setLastPage(r.meta.lastPage); } })
        .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load products.'));
    }, 250);
    return () => { alive = false; window.clearTimeout(t); };
  }, [search, page]);

  const save = async (p: Product) => {
    const raw = (drafts[p.id] ?? '').trim();
    if (raw !== '' && !(Number(raw) >= 0)) return setError('A level must be 0 or more.');
    setSavingId(p.id);
    setError('');
    try {
      const saved = await stockApi.setThreshold(p.id, raw === '' ? null : Number(raw));
      setRows((list) => (list ?? []).map((x) => (x.id === saved.id ? saved : x)));
      setDrafts((d) => { const n = { ...d }; delete n[p.id]; return n; });
      notifyDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <Dialog title="Product low-stock levels" subtitle={`Leave blank to use the studio-wide level (${studioLevel > 0 ? qty(studioLevel) : 'off'}). 0 = never warn for that product.`} onClose={onClose} labelledBy="levels-title" wide>
      <input className={inputClass} placeholder="Search products" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} aria-label="Search products" />
      <ErrorBox message={error} />
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="text-xs text-[var(--text-muted)]">No products.</p> : (
        <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="w-full text-xs">
            <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
              <tr><th className="text-left py-2 px-3">Product</th><th className="text-right py-2 px-3">In stock</th><th className="text-left py-2 px-3">Applies now</th><th className="text-left py-2 px-3">Own level</th><th className="py-2 px-3" /></tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {rows.map((p) => {
                const draft = drafts[p.id] ?? (p.lowStockThreshold === null ? '' : String(p.lowStockThreshold));
                const changed = draft !== (p.lowStockThreshold === null ? '' : String(p.lowStockThreshold));
                return (
                  <tr key={p.id}>
                    <td className="py-2 px-3 font-semibold">{p.name}<div className="font-normal text-[var(--text-muted)]">{p.category?.name}</div></td>
                    <td className="py-2 px-3 text-right font-mono">{qty(p.quantity)} {p.unit?.abbreviation ?? p.amountUnit}</td>
                    <td className="py-2 px-3">{p.alertLevel > 0 ? `low at ${qty(p.alertLevel)}` : 'no low alert'}{p.lowStockThreshold === null ? ' (studio)' : ''}</td>
                    <td className="py-2 px-3">
                      <input type="number" min={0} step="any" className={`${inputClass} w-28 font-mono py-1`} value={draft} placeholder="studio" onChange={(e) => setDrafts((d) => ({ ...d, [p.id]: e.target.value }))} aria-label={`Low-stock level for ${p.name}`} />
                    </td>
                    <td className="py-2 px-3 text-right">
                      <button type="button" className={plainButton} disabled={!changed || savingId === p.id} onClick={() => void save(p)}>{savingId === p.id ? 'Saving…' : 'Save'}</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {lastPage > 1 && (
        <div className="flex items-center justify-center gap-2 text-xs">
          <button type="button" className={plainButton} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
          <span>Page {page} of {lastPage}</span>
          <button type="button" className={plainButton} disabled={page >= lastPage} onClick={() => setPage((p) => p + 1)}>Next</button>
        </div>
      )}
    </Dialog>
  );
}
