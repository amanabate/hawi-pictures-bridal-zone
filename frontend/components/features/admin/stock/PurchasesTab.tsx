import React, { useEffect, useState } from 'react';
import { Plus, ShoppingCart, Trash2 } from 'lucide-react';
import { notifyDataChanged } from '@/lib/api-client';
import { usePaymentMethods } from '@/lib/studio-contact';
import { addisToday, newRequestId, Product, Purchase, qty, StockMeta, stockApi } from '@/lib/stock';
import { birr, dateLabel } from '@/lib/employees';
import { cardClass, ConfirmDialog, Dialog, ErrorBox, goldButton, inputClass, labelClass, plainButton, Spinner } from '../employees/ui';
import { EmptyState } from '../portal/parts';
import { ProductPicker } from './parts';

export default function PurchasesTab({ meta, onToast }: { meta: StockMeta | null; onToast: (m: string) => void }) {
  const [supplierId, setSupplierId] = useState('');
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
  const [openId, setOpenId] = useState<number | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let alive = true;
    stockApi.purchases({ supplierId, from, to, search: query, page })
      .then((r) => { if (!alive) return; setRows((prev) => (page === 1 ? r.data : [...(prev ?? []), ...r.data])); setMeta2(r.meta); setError(''); })
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load purchases.'));
    return () => { alive = false; };
  }, [supplierId, from, to, query, page, reloadKey]);

  const resetPage = () => setPage(1);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label className={labelClass} htmlFor="pu-search">Search</label>
          <input id="pu-search" className={inputClass} placeholder="Invoice or product" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div>
          <label className={labelClass} htmlFor="pu-sup">Supplier</label>
          <select id="pu-sup" className={inputClass} value={supplierId} onChange={(e) => { setSupplierId(e.target.value); resetPage(); }}>
            <option value="">All suppliers</option>
            {meta?.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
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
        <button type="button" className={goldButton} onClick={() => setRecording(true)} disabled={!meta}><Plus className="w-4 h-4" /> Record purchase</button>
      </div>
      {meta2 && <p className="text-xs text-[var(--text-muted)]">{meta2.total} purchase{meta2.total === 1 ? '' : 's'} · {birr(meta2.sum)} in total</p>}

      <ErrorBox message={error} />
      <div className={`${cardClass} overflow-hidden`}>
        {!rows ? <Spinner /> : rows.length === 0 ? (
          <EmptyState icon={ShoppingCart} title="No purchases recorded" hint="Record a purchase to add stock. One invoice can hold several products." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                <tr><th className="text-left py-2.5 px-4">Date</th><th className="text-left py-2.5 px-4">Invoice</th><th className="text-left py-2.5 px-4">Supplier</th><th className="text-left py-2.5 px-4">Products</th><th className="text-right py-2.5 px-4">Total</th><th className="text-left py-2.5 px-4">Recorded by</th></tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {rows.map((p) => (
                  <tr key={p.id} className="hover:bg-[var(--card-subtle)] cursor-pointer" onClick={() => setOpenId(p.id)}>
                    <td className="py-2.5 px-4 whitespace-nowrap">{dateLabel(p.purchaseDate)}</td>
                    <td className="py-2.5 px-4 font-mono">{p.reference ?? '—'}</td>
                    <td className="py-2.5 px-4">{p.supplier?.name ?? '—'}</td>
                    <td className="py-2.5 px-4">{p.items.map((i) => `${qty(i.quantity)} × ${i.productName}`).join(', ')}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">{birr(p.totalCost)}</td>
                    <td className="py-2.5 px-4">{p.recordedBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {meta2?.hasMore && <div className="p-3 text-center border-t border-[var(--border)]"><button type="button" className={plainButton} onClick={() => setPage((p) => p + 1)}>Load more</button></div>}
      </div>

      {recording && meta && (
        <PurchaseForm meta={meta} onClose={() => setRecording(false)} onSaved={(p) => {
          setRecording(false);
          setPage(1);
          setReloadKey((k) => k + 1);
          notifyDataChanged();
          onToast(`Purchase recorded: ${birr(p.totalCost)}. Stock and Finance expenses are updated.`);
        }} />
      )}
      {openId !== null && rows && <PurchaseDetail p={rows.find((r) => r.id === openId)!} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function PurchaseDetail({ p, onClose }: { p: Purchase; onClose: () => void }) {
  return (
    <Dialog title={`Purchase${p.reference ? ` ${p.reference}` : ''}`} subtitle={`${dateLabel(p.purchaseDate)} · ${p.supplier?.name ?? 'No supplier'} · recorded by ${p.recordedBy} ${dateLabel(p.recordedAt, true)}`} onClose={onClose} labelledBy="purchase-detail-title" wide>
      <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
        <table className="w-full text-xs">
          <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
            <tr><th className="text-left py-2 px-3">Product</th><th className="text-right py-2 px-3">Qty</th><th className="text-right py-2 px-3">Unit cost</th><th className="text-right py-2 px-3">Total</th><th className="text-left py-2 px-3">Batch</th><th className="text-left py-2 px-3">Expiry</th></tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {p.items.map((i) => (
              <tr key={i.id}>
                <td className="py-2 px-3 font-semibold">{i.productName}</td>
                <td className="py-2 px-3 text-right font-mono">{qty(i.quantity)} {i.unit}</td>
                <td className="py-2 px-3 text-right font-mono">{birr(i.unitCost)}</td>
                <td className="py-2 px-3 text-right font-mono">{birr(i.lineTotal)}</td>
                <td className="py-2 px-3">{i.batchNumber ?? '—'}</td>
                <td className="py-2 px-3">{i.expiryDate ? dateLabel(i.expiryDate) : '—'}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="border-t border-[var(--border)] font-bold"><td className="py-2 px-3" colSpan={3}>Total</td><td className="py-2 px-3 text-right font-mono">{birr(p.totalCost)}</td><td colSpan={2} /></tr></tfoot>
        </table>
      </div>
      {p.paymentMethod && <p className="text-xs">Paid by: <span className="capitalize">{p.paymentMethod}</span></p>}
      {p.notes && <p className="text-xs text-[var(--text-muted)] whitespace-pre-line">{p.notes}</p>}
      <p className="text-[11px] text-[var(--text-muted)]">To correct a mistake, reverse the purchase line in Stock History; the purchase stays on record.</p>
    </Dialog>
  );
}

interface Line { key: string; product: Product | null; quantity: string; unitCost: string; batchNumber: string; expiryDate: string }
const emptyLine = (): Line => ({ key: Math.random().toString(36).slice(2), product: null, quantity: '', unitCost: '', batchNumber: '', expiryDate: '' });

function PurchaseForm({ meta, onClose, onSaved }: { meta: StockMeta; onClose: () => void; onSaved: (p: Purchase) => void }) {
  const accounts = usePaymentMethods();
  const [requestId] = useState(newRequestId);
  const [supplierId, setSupplierId] = useState('');
  const [date, setDate] = useState(addisToday());
  const [reference, setReference] = useState('');
  const [method, setMethod] = useState('cash');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const lineTotal = (l: Line) => Math.round((Number(l.quantity) || 0) * (Number(l.unitCost) || 0) * 100) / 100;
  const total = lines.reduce((s, l) => s + lineTotal(l), 0);
  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const check = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (date > addisToday()) return setError('The purchase date cannot be in the future.');
    const filled = lines.filter((l) => l.product);
    if (filled.length === 0) return setError('Add at least one product.');
    if (new Set(filled.map((l) => l.product!.id)).size !== filled.length) return setError('Each product can appear once; add the quantities together.');
    for (const l of filled) {
      if (!(Number(l.quantity) > 0)) return setError(`Enter the quantity for ${l.product!.name}.`);
      if (!l.product!.unit?.allowsDecimals && !Number.isInteger(Number(l.quantity))) return setError(`${l.product!.unit?.name} of ${l.product!.name} are counted in whole numbers.`);
      if (l.unitCost === '' || Number(l.unitCost) < 0) return setError(`Enter the unit price for ${l.product!.name}.`);
    }
    setConfirming(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      const saved = await stockApi.createPurchase({
        supplierId: supplierId ? Number(supplierId) : null, purchaseDate: date, reference: reference.trim() || null, paymentMethod: method, notes: notes.trim() || null, requestId,
        items: lines.filter((l) => l.product).map((l) => ({ productId: l.product!.id, quantity: Number(l.quantity), unitCost: Number(l.unitCost), batchNumber: l.batchNumber.trim() || null, expiryDate: l.expiryDate || null }))
      });
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record the purchase.');
      setConfirming(false);
      setSaving(false);
    }
  };

  return (
    <Dialog title="Record stock purchase" subtitle="Stock goes up for each product, and the total is recorded once as a Finance expense." onClose={onClose} labelledBy="purchase-form-title" wide>
      <form onSubmit={check} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div>
            <label className={labelClass} htmlFor="pf-sup">Supplier</label>
            <select id="pf-sup" className={inputClass} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">— none —</option>
              {meta.suppliers.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="pf-date">Purchase date</label>
            <input id="pf-date" type="date" max={addisToday()} className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label className={labelClass} htmlFor="pf-ref">Invoice / reference</label>
            <input id="pf-ref" className={`${inputClass} font-mono`} maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} />
          </div>
          <div>
            <label className={labelClass} htmlFor="pf-method">Paid by</label>
            <select id="pf-method" className={inputClass} value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="cash">Cash</option>
              {accounts.map((a) => <option key={a.provider} value={a.provider}>{a.name}</option>)}
              <option value="credit">On credit (not yet paid)</option>
            </select>
          </div>
        </div>

        <div className="space-y-2">
          {lines.map((l, n) => (
            <div key={l.key} className="p-3 rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] grid grid-cols-2 sm:grid-cols-12 gap-2 items-end">
              <div className="col-span-2 sm:col-span-4">
                <label className={labelClass}>Product {n + 1}</label>
                <ProductPicker value={l.product} onChange={(p) => update(l.key, { product: p, unitCost: p && l.unitCost === '' ? String(p.purchasePrice) : l.unitCost })} />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass} htmlFor={`q-${l.key}`}>Quantity{l.product?.unit ? ` (${l.product.unit.abbreviation ?? l.product.unit.name})` : ''}</label>
                <input id={`q-${l.key}`} type="number" min={0} step={l.product?.unit?.allowsDecimals ? '0.001' : '1'} className={`${inputClass} font-mono`} value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass} htmlFor={`c-${l.key}`}>Unit price</label>
                <input id={`c-${l.key}`} type="number" min={0} step="0.01" className={`${inputClass} font-mono`} value={l.unitCost} onChange={(e) => update(l.key, { unitCost: e.target.value })} />
              </div>
              <div className="sm:col-span-1">
                <label className={labelClass} htmlFor={`b-${l.key}`}>Batch</label>
                <input id={`b-${l.key}`} className={inputClass} maxLength={60} value={l.batchNumber} onChange={(e) => update(l.key, { batchNumber: e.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass} htmlFor={`e-${l.key}`}>Expiry</label>
                <input id={`e-${l.key}`} type="date" className={inputClass} value={l.expiryDate} onChange={(e) => update(l.key, { expiryDate: e.target.value })} />
              </div>
              <div className="sm:col-span-1 flex items-center justify-between gap-1 pb-2">
                <span className="font-mono text-[11px] tabular-nums">{birr(lineTotal(l))}</span>
                {lines.length > 1 && (
                  <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label={`Remove product ${n + 1}`} className="p-1 text-[var(--text-muted)] hover:text-red-600">
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
          <button type="button" className={plainButton} onClick={() => setLines((ls) => [...ls, emptyLine()])}><Plus className="w-4 h-4" /> Add another product</button>
        </div>

        <div>
          <label className={labelClass} htmlFor="pf-notes">Notes (optional)</label>
          <textarea id="pf-notes" className={`${inputClass} min-h-14`} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <ErrorBox message={error} />
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-bold">Total: <span className="font-mono">{birr(total)}</span></span>
          <div className="flex gap-2">
            <button type="button" className={plainButton} onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className={goldButton} disabled={saving}>Review purchase</button>
          </div>
        </div>
      </form>
      {confirming && (
        <ConfirmDialog
          title="Record this purchase?"
          message={<>
            <p>{lines.filter((l) => l.product).map((l) => `${qty(Number(l.quantity))} × ${l.product!.name}`).join(', ')}</p>
            <p>Total <strong>{birr(total)}</strong>{supplierId ? ` from ${meta.suppliers.find((s) => String(s.id) === supplierId)?.name}` : ''} on {dateLabel(date)}.</p>
          </>}
          confirmLabel="Record purchase"
          busy={saving}
          onConfirm={save}
          onCancel={() => setConfirming(false)}
        />
      )}
    </Dialog>
  );
}
