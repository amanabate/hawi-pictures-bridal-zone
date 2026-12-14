import React, { useEffect, useState } from 'react';
import { Pencil, Plus, ShoppingCart } from 'lucide-react';
import { notifyDataChanged } from '@/lib/api-client';
import { newRequestId, Product, Purchase, qty, StockMeta, stockApi } from '@/lib/stock';
import { birr, dateLabel } from '@/lib/employees';
import { cardClass, Dialog, ErrorBox, goldButton, inputClass, labelClass, plainButton, Spinner } from '../employees/ui';
import { EmptyState } from '../portal/parts';
import { ProductPicker } from './parts';

export default function PurchasesTab({ meta, onToast }: { meta: StockMeta | null; onToast: (m: string) => void }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Purchase[] | null>(null);
  const [meta2, setMeta2] = useState<{ total: number; hasMore: boolean; sum: number } | null>(null);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [recording, setRecording] = useState(false);
  const [editing, setEditing] = useState<Purchase | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let alive = true;
    stockApi.purchases({ from, to, search: query, page })
      .then((r) => { if (!alive) return; setRows((prev) => (page === 1 ? r.data : [...(prev ?? []), ...r.data])); setMeta2(r.meta); setError(''); })
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load purchases.'));
    return () => { alive = false; };
  }, [from, to, query, page, reloadKey]);

  const resetPage = () => setPage(1);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label className={labelClass} htmlFor="pu-search">Search</label>
          <input id="pu-search" className={inputClass} placeholder="Product name" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div>
          <label className={labelClass} htmlFor="pu-from">From</label>
          <input id="pu-from" type="date" className={inputClass} value={from} onChange={(e) => { setFrom(e.target.value); resetPage(); }} />
        </div>
        <div>
          <label className={labelClass} htmlFor="pu-to">To</label>
          <input id="pu-to" type="date" className={inputClass} value={to} onChange={(e) => { setTo(e.target.value); resetPage(); }} />
        </div>
        <span className="flex-1" />
        <button type="button" className={goldButton} onClick={() => setRecording(true)} disabled={!meta}><Plus className="w-4 h-4" /> New Purchase</button>
      </div>
      {meta2 && <p className="text-xs text-[var(--text-muted)]">{meta2.total} purchase{meta2.total === 1 ? '' : 's'} · {birr(meta2.sum)} in total</p>}

      <ErrorBox message={error} />
      <div className={`${cardClass} overflow-hidden`}>
        {!rows ? <Spinner /> : rows.length === 0 ? (
          <EmptyState icon={ShoppingCart} title="No purchases recorded" hint="Use New Purchase to add stock: choose the product, quantity and price." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                <tr><th className="text-left py-2.5 px-4">Date</th><th className="text-left py-2.5 px-4">Product</th><th className="text-right py-2.5 px-4">Quantity</th><th className="text-right py-2.5 px-4">Price each</th><th className="text-right py-2.5 px-4">Total</th><th className="text-left py-2.5 px-4">Recorded by</th><th className="py-2.5 px-4"><span className="sr-only">Actions</span></th></tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {rows.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2.5 px-4 whitespace-nowrap">{dateLabel(p.purchaseDate)}</td>
                    <td className="py-2.5 px-4 font-semibold">{p.items.map((i) => i.productName).join(', ')}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{p.items.map((i) => `${qty(i.quantity)} ${i.amountUnit ?? ''}`).join(', ')}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{p.items.length === 1 ? birr(p.items[0].unitCost) : '—'}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">{birr(p.totalCost)}</td>
                    <td className="py-2.5 px-4">{p.recordedBy}<div className="text-[10px] text-[var(--text-muted)]">{dateLabel(p.recordedAt, true)}</div></td>
                    <td className="py-2.5 px-4 text-right">
                      {p.items.length === 1 && (
                        <button type="button" className={plainButton} onClick={() => setEditing(p)} aria-label={`Edit purchase of ${p.items[0].productName}`}><Pencil className="w-3.5 h-3.5" /> Edit</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-[var(--card-subtle)] border-t-2 border-[var(--border)]">
                <tr>
                  <td colSpan={4} className="py-2.5 px-4 font-bold text-[var(--text)]">Total ({meta2?.total ?? rows.length} purchase{(meta2?.total ?? rows.length) === 1 ? '' : 's'})</td>
                  <td className="py-2.5 px-4 text-right font-mono font-bold text-[var(--text)]">{birr(rows.reduce((sum, p) => sum + p.totalCost, 0))}</td>
                  <td colSpan={2}></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {meta2?.hasMore && <div className="p-3 text-center border-t border-[var(--border)]"><button type="button" className={plainButton} onClick={() => setPage((p) => p + 1)}>Load more</button></div>}
      </div>

      {editing && (
        <EditPurchaseForm purchase={editing} onClose={() => setEditing(null)} onSaved={(p) => {
          setEditing(null);
          setRows(null);
          setPage(1);
          setReloadKey((k) => k + 1);
          notifyDataChanged();
          onToast(`Purchase corrected: ${qty(p.items[0]?.quantity)} ${p.items[0]?.amountUnit ?? ''} ${p.items[0]?.productName} at ${birr(p.items[0]?.unitCost ?? 0)} each. Stock and Finance are updated.`);
        }} />
      )}
      {recording && meta && (
        <PurchaseForm onClose={() => setRecording(false)} onSaved={(p) => {
          setRecording(false);
          setRows(null);
          setPage(1);
          setReloadKey((k) => k + 1);
          notifyDataChanged();
          onToast(`Purchase saved: ${qty(p.items[0]?.quantity)} ${p.items[0]?.productName} for ${birr(p.totalCost)}. Stock and Finance are updated.`);
        }} />
      )}
    </div>
  );
}

/** New Purchase: product, quantity, price. The date is today; the user is recorded; Finance gets one expense. */
function PurchaseForm({ onClose, onSaved }: { onClose: () => void; onSaved: (p: Purchase) => void }) {
  const [requestId] = useState(newRequestId);
  const [product, setProduct] = useState<Product | null>(null);
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const total = Math.round((Number(quantity) || 0) * (Number(price) || 0) * 100) / 100;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!product) return setError('Choose the product.');
    if (!(Number(quantity) > 0)) return setError('Enter the quantity bought.');
    if (price === '' || Number(price) < 0) return setError('Enter the price for each (0 or more).');
    setSaving(true);
    try {
      onSaved(await stockApi.createPurchase({ requestId, items: [{ productId: product.id, quantity: Number(quantity), unitCost: Number(price) }] }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the purchase.');
      setSaving(false);
    }
  };

  return (
    <Dialog title="New Purchase" subtitle="Stock goes up, and the cost is recorded once in Finance. Today's date is used." onClose={onClose} labelledBy="purchase-form-title">
      <form onSubmit={save} className="space-y-3">
        <div>
          <span className={labelClass}>Product</span>
          <ProductPicker value={product} autoFocus onChange={(p) => { setProduct(p); setPrice(p && p.purchasePrice > 0 ? String(p.purchasePrice) : ''); }} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass} htmlFor="pf-qty">Quantity{product ? ` (${product.amountUnit})` : ''}</label>
            <input id="pf-qty" type="number" min={0} step="any" inputMode="decimal" className={`${inputClass} font-mono`} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </div>
          <div>
            <label className={labelClass} htmlFor="pf-price">Purchase price each (Birr)</label>
            <input id="pf-price" type="number" min={0} step="0.01" inputMode="decimal" className={`${inputClass} font-mono`} value={price} onChange={(e) => setPrice(e.target.value)} />
          </div>
        </div>
        {product && product.purchasePrice > 0 && <p className="text-[11px] text-[var(--text-muted)]">Last purchase price: {birr(product.purchasePrice)}. Change it if the price is different this time; earlier purchases keep their own price.</p>}
        {product && Number(quantity) > 0 && (
          <p className="text-xs text-[var(--text-muted)]">Total <strong className="text-[var(--text)] font-mono">{birr(total)}</strong> · stock {qty(product.quantity)} → <strong className="text-[var(--text)]">{qty(product.quantity + Number(quantity))}</strong> {product.amountUnit}</p>
        )}
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={plainButton} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={goldButton} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Fix a wrong quantity or price. The difference goes into Stock History as a correction; Finance is updated. */
function EditPurchaseForm({ purchase, onClose, onSaved }: { purchase: Purchase; onClose: () => void; onSaved: (p: Purchase) => void }) {
  const item = purchase.items[0];
  const [quantity, setQuantity] = useState(String(item.quantity));
  const [price, setPrice] = useState(String(item.unitCost));
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const total = Math.round((Number(quantity) || 0) * (Number(price) || 0) * 100) / 100;
  const diff = (Number(quantity) || 0) - item.quantity;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!(Number(quantity) > 0)) return setError('Enter the correct quantity.');
    if (price === '' || Number(price) < 0) return setError('Enter the correct price (0 or more).');
    if (Number(quantity) === item.quantity && Number(price) === item.unitCost) return setError('Nothing changed.');
    setSaving(true);
    try {
      onSaved(await stockApi.updatePurchase(purchase.id, { quantity: Number(quantity), unitCost: Number(price), reason: reason.trim() || null }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
      setSaving(false);
    }
  };

  return (
    <Dialog title={`Edit purchase: ${item.productName}`} subtitle={`Bought ${dateLabel(purchase.purchaseDate)} · recorded by ${purchase.recordedBy}`} onClose={onClose} labelledBy="edit-purchase-title">
      <form onSubmit={save} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass} htmlFor="ep-qty">Correct quantity ({item.amountUnit})</label>
            <input id="ep-qty" type="number" min={0} step="any" inputMode="decimal" className={`${inputClass} font-mono`} value={quantity} onChange={(e) => setQuantity(e.target.value)} autoFocus />
          </div>
          <div>
            <label className={labelClass} htmlFor="ep-price">Correct price each (Birr)</label>
            <input id="ep-price" type="number" min={0} step="0.01" inputMode="decimal" className={`${inputClass} font-mono`} value={price} onChange={(e) => setPrice(e.target.value)} />
          </div>
        </div>
        <div>
          <label className={labelClass} htmlFor="ep-reason">Reason (optional)</label>
          <input id="ep-reason" className={inputClass} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Typing mistake" />
        </div>
        <p className="text-xs text-[var(--text-muted)]">
          Was {qty(item.quantity)} × {birr(item.unitCost)} = {birr(item.lineTotal)}. Now <strong className="text-[var(--text)]">{birr(total)}</strong>
          {diff !== 0 && Number.isFinite(diff) && <> · stock {diff > 0 ? '+' : '−'}{qty(Math.abs(diff))} {item.amountUnit}</>}.
          The change is saved in Stock History; the original entry is kept.
        </p>
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={plainButton} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={goldButton} disabled={saving}>{saving ? 'Saving…' : 'Save correction'}</button>
        </div>
      </form>
    </Dialog>
  );
}
