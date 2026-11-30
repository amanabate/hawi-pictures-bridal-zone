import React, { useCallback, useEffect, useState } from 'react';
import { Boxes, Pencil, Plus, Search, Settings2, SlidersHorizontal } from 'lucide-react';
import { notifyDataChanged } from '@/lib/api-client';
import { addisToday, Product, ProductDetail, qty, StockMeta, StockStatus, stockApi } from '@/lib/stock';
import { birr, dateLabel } from '@/lib/employees';
import { cardClass, ConfirmDialog, Dialog, ErrorBox, goldButton, inputClass, labelClass, plainButton, Spinner } from '../employees/ui';
import { EmptyState } from '../portal/parts';
import { MovementPill, QtyChange, StockPill } from './parts';
import { tabButton } from './hooks';

export default function ProductsTab({ meta, focusProductId, onToast }: { meta: StockMeta | null; focusProductId: number | null; onToast: (m: string) => void }) {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [stockStatus, setStockStatus] = useState<StockStatus | ''>('');
  const [status, setStatus] = useState<'active' | 'inactive' | 'all'>('active');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ rows: Product[]; total: number; lastPage: number } | null>(null);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const [openId, setOpenId] = useState<number | null>(focusProductId);
  const [managing, setManaging] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let alive = true;
    stockApi.products({ search: query, categoryId, stockStatus, status, page, perPage: 25 })
      .then((r) => { if (alive) { setData({ rows: r.data, total: r.meta.total, lastPage: r.meta.lastPage }); setError(''); } })
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load products.'));
    return () => { alive = false; };
  }, [query, categoryId, stockStatus, status, page, reloadKey]);

  const reload = useCallback(() => { setReloadKey((k) => k + 1); notifyDataChanged(); }, []);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-48 max-w-sm">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
          <input className={`${inputClass} pl-9`} placeholder="Search name or code" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search products" />
        </div>
        <select className={`${inputClass} w-auto`} value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setPage(1); }} aria-label="Category">
          <option value="">All categories</option>
          {meta?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}{c.isActive ? '' : ' (off)'}</option>)}
        </select>
        <div className="flex gap-1 p-1 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)]" role="tablist" aria-label="Stock status">
          {([['', 'All'], ['in_stock', 'In stock'], ['low_stock', 'Low'], ['out_of_stock', 'Out']] as Array<[StockStatus | '', string]>).map(([id, label]) => (
            <button key={id || 'all'} type="button" role="tab" aria-selected={stockStatus === id} className={tabButton(stockStatus === id)} onClick={() => { setStockStatus(id); setPage(1); }}>{label}</button>
          ))}
        </div>
        <select className={`${inputClass} w-auto`} value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPage(1); }} aria-label="Product status">
          <option value="active">Active products</option>
          <option value="inactive">Deactivated</option>
          <option value="all">All products</option>
        </select>
        <span className="flex-1" />
        <button type="button" className={plainButton} onClick={() => setManaging(true)}><Settings2 className="w-4 h-4" /> Categories & units</button>
        <button type="button" className={goldButton} onClick={() => setEditing('new')} disabled={!meta}><Plus className="w-4 h-4" /> Add product</button>
      </div>

      <ErrorBox message={error} />
      <div className={`${cardClass} overflow-hidden`}>
        {!data ? <Spinner /> : data.rows.length === 0 ? (
          <EmptyState icon={Boxes} title={query || categoryId || stockStatus ? 'No product matches these filters' : 'No products yet'} hint="Add your first product; its opening quantity is recorded in the stock history." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="text-left py-2.5 px-4">Product</th>
                  <th className="text-left py-2.5 px-4">Category</th>
                  <th className="text-right py-2.5 px-4">In stock</th>
                  <th className="text-right py-2.5 px-4">Minimum</th>
                  <th className="text-left py-2.5 px-4">Status</th>
                  <th className="text-right py-2.5 px-4">Unit cost</th>
                  <th className="text-right py-2.5 px-4">Value</th>
                  <th className="text-left py-2.5 px-4">Expiry</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {data.rows.map((p) => (
                  <tr key={p.id} className="hover:bg-[var(--card-subtle)] cursor-pointer" onClick={() => setOpenId(p.id)}>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-[var(--text)]">{p.name}{p.status === 'inactive' && <span className="ml-1.5 text-[10px] font-bold text-[var(--text-muted)]">(deactivated)</span>}</div>
                      <div className="font-mono text-[var(--text-muted)]">{p.sku}</div>
                    </td>
                    <td className="py-2.5 px-4">{p.category?.name}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">{qty(p.quantity)} <span className="font-sans font-normal text-[var(--text-muted)]">{p.unit?.abbreviation ?? p.unit?.name}</span></td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{qty(p.minStock)}</td>
                    <td className="py-2.5 px-4"><StockPill status={p.stockStatus} /></td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{birr(p.purchasePrice)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{birr(p.value)}</td>
                    <td className={`py-2.5 px-4 whitespace-nowrap ${p.expiryDate && p.expiryDate < addisToday() ? 'text-red-600 dark:text-red-400 font-semibold' : ''}`}>{p.expiryDate ? dateLabel(p.expiryDate) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {data && data.lastPage > 1 && (
        <div className="flex items-center justify-center gap-2 text-xs">
          <button type="button" className={plainButton} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
          <span className="text-[var(--text-muted)]">Page {page} of {data.lastPage} · {data.total} products</span>
          <button type="button" className={plainButton} disabled={page >= data.lastPage} onClick={() => setPage((p) => p + 1)}>Next</button>
        </div>
      )}

      {editing && meta && (
        <ProductForm meta={meta} existing={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
          onSaved={(p, created) => { setEditing(null); reload(); onToast(created ? `${p.name} added (${p.sku}).` : `${p.name} saved.`); setOpenId(p.id); }} />
      )}
      {openId !== null && !editing && (
        <ProductDetailDialog id={openId} onClose={() => setOpenId(null)} onEdit={(p) => setEditing(p)} onChanged={(m) => { reload(); onToast(m); }} />
      )}
      {managing && meta && <CategoriesUnitsDialog meta={meta} onClose={() => setManaging(false)} onChanged={() => notifyDataChanged()} />}
    </div>
  );
}

function ProductForm({ meta, existing, onClose, onSaved }: { meta: StockMeta; existing: Product | null; onClose: () => void; onSaved: (p: Product, created: boolean) => void }) {
  const [f, setF] = useState({
    name: existing?.name ?? '',
    sku: existing?.sku ?? '',
    categoryId: String(existing?.category?.id ?? meta.categories.find((c) => c.isActive)?.id ?? ''),
    unitId: String(existing?.unit?.id ?? meta.units.find((u) => u.isActive)?.id ?? ''),
    description: existing?.description ?? '',
    purchasePrice: existing ? String(existing.purchasePrice) : '',
    sellingPrice: existing?.sellingPrice != null ? String(existing.sellingPrice) : '',
    minStock: existing ? String(existing.minStock) : '0',
    initialQuantity: '0',
    supplierId: String(existing?.supplier?.id ?? ''),
    expiryDate: existing?.expiryDate ?? ''
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!f.name.trim()) return setError('Enter the product name.');
    if (f.purchasePrice === '' || Number(f.purchasePrice) < 0) return setError('Enter the purchase price (0 or more).');
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        name: f.name.trim(), categoryId: Number(f.categoryId), unitId: Number(f.unitId), description: f.description.trim() || null,
        purchasePrice: Number(f.purchasePrice), sellingPrice: f.sellingPrice === '' ? null : Number(f.sellingPrice), minStock: Number(f.minStock || 0),
        supplierId: f.supplierId ? Number(f.supplierId) : null, expiryDate: f.expiryDate || null
      };
      if (f.sku.trim()) body.sku = f.sku.trim();
      if (!existing) body.initialQuantity = Number(f.initialQuantity || 0);
      const saved = existing ? await stockApi.updateProduct(existing.id, body) : await stockApi.createProduct(body);
      onSaved(saved, !existing);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the product.');
      setSaving(false);
    }
  };

  const unit = meta.units.find((u) => String(u.id) === f.unitId);
  return (
    <Dialog title={existing ? `Edit ${existing.name}` : 'Add product'} subtitle={existing ? 'Stock quantity changes only through purchases, usage or a stock correction.' : undefined} onClose={onClose} labelledBy="product-form-title" wide>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="pf-name">Product name</label>
            <input id="pf-name" className={inputClass} maxLength={255} value={f.name} onChange={set('name')} autoFocus />
          </div>
          <div>
            <label className={labelClass} htmlFor="pf-sku">Code / SKU {existing ? '' : '(blank = automatic)'}</label>
            <input id="pf-sku" className={`${inputClass} font-mono`} maxLength={40} value={f.sku} onChange={set('sku')} placeholder="PRD-0001" />
          </div>
          <div>
            <label className={labelClass} htmlFor="pf-cat">Category</label>
            <select id="pf-cat" className={inputClass} value={f.categoryId} onChange={set('categoryId')}>
              {meta.categories.filter((c) => c.isActive || String(c.id) === f.categoryId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="pf-unit">Unit of measurement</label>
            <select id="pf-unit" className={inputClass} value={f.unitId} onChange={set('unitId')}>
              {meta.units.filter((u) => u.isActive || String(u.id) === f.unitId).map((u) => <option key={u.id} value={u.id}>{u.name}{u.allowsDecimals ? ' (decimals)' : ''}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="pf-sup">Supplier (optional)</label>
            <select id="pf-sup" className={inputClass} value={f.supplierId} onChange={set('supplierId')}>
              <option value="">—</option>
              {meta.suppliers.filter((s) => s.isActive || String(s.id) === f.supplierId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="pf-buy">Purchase price per unit (Birr)</label>
            <input id="pf-buy" type="number" min={0} step="0.01" className={`${inputClass} font-mono`} value={f.purchasePrice} onChange={set('purchasePrice')} />
          </div>
          <div>
            <label className={labelClass} htmlFor="pf-sell">Selling price (optional)</label>
            <input id="pf-sell" type="number" min={0} step="0.01" className={`${inputClass} font-mono`} value={f.sellingPrice} onChange={set('sellingPrice')} />
          </div>
          <div>
            <label className={labelClass} htmlFor="pf-min">Minimum stock level</label>
            <input id="pf-min" type="number" min={0} step={unit?.allowsDecimals ? '0.001' : '1'} className={`${inputClass} font-mono`} value={f.minStock} onChange={set('minStock')} />
          </div>
          {!existing && (
            <div>
              <label className={labelClass} htmlFor="pf-init">Current quantity (opening stock)</label>
              <input id="pf-init" type="number" min={0} step={unit?.allowsDecimals ? '0.001' : '1'} className={`${inputClass} font-mono`} value={f.initialQuantity} onChange={set('initialQuantity')} />
            </div>
          )}
          <div>
            <label className={labelClass} htmlFor="pf-exp">Expiry date (if applicable)</label>
            <input id="pf-exp" type="date" className={inputClass} value={f.expiryDate} onChange={set('expiryDate')} />
          </div>
          <div className="sm:col-span-3">
            <label className={labelClass} htmlFor="pf-desc">Description (optional)</label>
            <textarea id="pf-desc" className={`${inputClass} min-h-16`} maxLength={2000} value={f.description} onChange={set('description')} />
          </div>
        </div>
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={plainButton} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={goldButton} disabled={saving}>{saving ? 'Saving…' : existing ? 'Save changes' : 'Add product'}</button>
        </div>
      </form>
    </Dialog>
  );
}

function ProductDetailDialog({ id, onClose, onEdit, onChanged }: { id: number; onClose: () => void; onEdit: (p: Product) => void; onChanged: (message: string) => void }) {
  const [p, setP] = useState<ProductDetail | null>(null);
  const [error, setError] = useState('');
  const [adjusting, setAdjusting] = useState(false);
  const [confirmStatus, setConfirmStatus] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    stockApi.product(id).then(setP).catch((err) => setError(err instanceof Error ? err.message : 'Could not load the product.'));
  }, [id, reloadKey]);

  const toggleStatus = async () => {
    if (!p) return;
    setBusy(true);
    try {
      await stockApi.updateProduct(p.id, { status: p.status === 'active' ? 'inactive' : 'active' });
      setConfirmStatus(false);
      setReloadKey((k) => k + 1);
      onChanged(p.status === 'active' ? `${p.name} deactivated. Its history is kept.` : `${p.name} is active again.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title={p?.name ?? 'Product'} subtitle={p ? `${p.sku} · ${p.category?.name ?? ''}` : undefined} onClose={onClose} labelledBy="product-detail-title" wide>
      <ErrorBox message={error} />
      {!p ? (!error && <Spinner />) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <StockPill status={p.stockStatus} />
            {p.status === 'inactive' && <span className="px-2 py-0.5 rounded-full border border-[var(--border)] text-[10px] font-bold text-[var(--text-muted)]">Deactivated</span>}
            <span className="flex-1" />
            <button type="button" className={plainButton} onClick={() => onEdit(p)}><Pencil className="w-3.5 h-3.5" /> Edit</button>
            {p.status === 'active' && <button type="button" className={plainButton} onClick={() => setAdjusting(true)}><SlidersHorizontal className="w-3.5 h-3.5" /> Stock correction</button>}
            <button type="button" className={plainButton} onClick={() => setConfirmStatus(true)}>{p.status === 'active' ? 'Deactivate' : 'Activate'}</button>
          </div>

          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            {[
              ['In stock', `${qty(p.quantity)} ${p.unit?.name ?? ''}`],
              ['Minimum', `${qty(p.minStock)} ${p.unit?.name ?? ''}`],
              ['Purchase price', birr(p.purchasePrice)],
              ['Selling price', p.sellingPrice != null ? birr(p.sellingPrice) : '—'],
              ['Stock value', birr(p.value)],
              ['Supplier', p.supplier?.name ?? '—'],
              ['Expiry', p.expiryDate ? dateLabel(p.expiryDate) : '—'],
              ['Last change', dateLabel(p.updatedAt, true)]
            ].map(([k, v]) => (
              <div key={k} className="p-2.5 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)]">
                <dt className="text-[10px] uppercase tracking-wider font-semibold text-[var(--text-muted)]">{k}</dt>
                <dd className="font-semibold text-[var(--text)] mt-0.5">{v}</dd>
              </div>
            ))}
          </dl>
          {p.description && <p className="text-xs text-[var(--text-muted)] whitespace-pre-line">{p.description}</p>}

          {adjusting && <AdjustForm product={p} onCancel={() => setAdjusting(false)} onSaved={(m) => { setAdjusting(false); setReloadKey((k) => k + 1); onChanged(m); }} />}

          <h4 className="font-serif font-bold text-[var(--text)]">Stock history</h4>
          <div className="overflow-x-auto rounded-xl border border-[var(--border)] max-h-72">
            <table className="w-full text-xs">
              <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider sticky top-0">
                <tr><th className="text-left py-2 px-3">When</th><th className="text-left py-2 px-3">Type</th><th className="text-right py-2 px-3">Before</th><th className="text-right py-2 px-3">Change</th><th className="text-right py-2 px-3">After</th><th className="text-left py-2 px-3">By</th><th className="text-left py-2 px-3">Description</th></tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {p.movements.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2 px-3 whitespace-nowrap">{dateLabel(m.createdAt, true)}</td>
                    <td className="py-2 px-3"><MovementPill type={m.type} /></td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">{qty(m.quantityBefore)}</td>
                    <td className="py-2 px-3 text-right"><QtyChange value={m.quantityChange} /></td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">{qty(m.quantityAfter)}</td>
                    <td className="py-2 px-3">{m.user}{m.employee && m.employee !== m.user ? <div className="text-[var(--text-muted)]">for {m.employee}</div> : null}</td>
                    <td className="py-2 px-3 text-[var(--text-muted)]">{m.description}</td>
                  </tr>
                ))}
                {p.movements.length === 0 && <tr><td colSpan={7} className="py-4 text-center text-[var(--text-muted)]">No movements yet.</td></tr>}
              </tbody>
            </table>
          </div>

          {p.purchases.length > 0 && (
            <>
              <h4 className="font-serif font-bold text-[var(--text)]">Purchases and batches</h4>
              <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
                <table className="w-full text-xs">
                  <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                    <tr><th className="text-left py-2 px-3">Date</th><th className="text-left py-2 px-3">Invoice</th><th className="text-left py-2 px-3">Supplier</th><th className="text-right py-2 px-3">Qty</th><th className="text-right py-2 px-3">Unit cost</th><th className="text-left py-2 px-3">Batch</th><th className="text-left py-2 px-3">Expiry</th></tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {p.purchases.map((i, n) => (
                      <tr key={n}>
                        <td className="py-2 px-3 whitespace-nowrap">{dateLabel(i.date)}</td><td className="py-2 px-3 font-mono">{i.reference ?? '—'}</td><td className="py-2 px-3">{i.supplier ?? '—'}</td>
                        <td className="py-2 px-3 text-right font-mono">{qty(i.quantity)}</td><td className="py-2 px-3 text-right font-mono">{birr(i.unitCost)}</td>
                        <td className="py-2 px-3">{i.batch ?? '—'}</td><td className="py-2 px-3">{i.expiryDate ? dateLabel(i.expiryDate) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {confirmStatus && (
            <ConfirmDialog
              title={p.status === 'active' ? `Deactivate ${p.name}?` : `Activate ${p.name}?`}
              message={p.status === 'active' ? 'It disappears from purchase and usage forms. Its stock history and reports are kept, and you can activate it again later.' : 'It can be bought and used again.'}
              confirmLabel={p.status === 'active' ? 'Deactivate' : 'Activate'}
              busy={busy}
              danger={p.status === 'active'}
              onConfirm={toggleStatus}
              onCancel={() => setConfirmStatus(false)}
            />
          )}
        </>
      )}
    </Dialog>
  );
}

function AdjustForm({ product, onCancel, onSaved }: { product: Product; onCancel: () => void; onSaved: (message: string) => void }) {
  const [type, setType] = useState<'adjustment' | 'return' | 'damaged' | 'expired'>('adjustment');
  const [counted, setCounted] = useState(String(product.quantity));
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const step = product.unit?.allowsDecimals ? '0.001' : '1';
  const change = type === 'adjustment' ? Number(counted) - product.quantity : -Number(amount || 0);

  const check = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!reason.trim()) return setError('Give a reason.');
    if (type === 'adjustment' && (counted === '' || Number(counted) < 0)) return setError('Enter the counted quantity.');
    if (type !== 'adjustment' && !(Number(amount) > 0)) return setError('Enter the quantity to take out.');
    if (change === 0) return setError('Nothing changes: the count matches the stock on record.');
    if (product.quantity + change < 0) return setError(`Only ${qty(product.quantity)} in stock.`);
    setConfirming(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      const body = type === 'adjustment' ? { type, countedQuantity: Number(counted), reason: reason.trim() } : { type, quantity: Number(amount), reason: reason.trim() };
      const m = await stockApi.adjust(product.id, body);
      onSaved(`${product.name}: ${m.quantityChange > 0 ? '+' : ''}${qty(m.quantityChange)} → ${qty(m.quantityAfter)} in stock.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
      setConfirming(false);
      setSaving(false);
    }
  };

  return (
    <form onSubmit={check} className="p-3 rounded-xl border border-[var(--gold)]/40 bg-[var(--gold)]/5 space-y-2">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div>
          <label className={labelClass} htmlFor="adj-type">Correction</label>
          <select id="adj-type" className={inputClass} value={type} onChange={(e) => setType(e.target.value as typeof type)}>
            <option value="adjustment">Stock count / manual adjustment</option>
            <option value="damaged">Damaged products</option>
            <option value="expired">Expired products</option>
            <option value="return">Returned to supplier</option>
          </select>
        </div>
        {type === 'adjustment' ? (
          <div>
            <label className={labelClass} htmlFor="adj-count">Counted quantity ({product.unit?.name})</label>
            <input id="adj-count" type="number" min={0} step={step} className={`${inputClass} font-mono`} value={counted} onChange={(e) => setCounted(e.target.value)} />
          </div>
        ) : (
          <div>
            <label className={labelClass} htmlFor="adj-qty">Quantity to take out</label>
            <input id="adj-qty" type="number" min={0} step={step} className={`${inputClass} font-mono`} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
        )}
        <div>
          <label className={labelClass} htmlFor="adj-reason">Reason</label>
          <input id="adj-reason" className={inputClass} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Monthly count" />
        </div>
      </div>
      <p className="text-[11px] text-[var(--text-muted)]">On record: {qty(product.quantity)} → after: {qty(Math.max(0, product.quantity + (Number.isFinite(change) ? change : 0)))} {product.unit?.name}. Recorded in the stock history; nothing is overwritten.</p>
      <ErrorBox message={error} />
      <div className="flex justify-end gap-2">
        <button type="button" className={plainButton} onClick={onCancel}>Cancel</button>
        <button type="submit" className={goldButton}>Review</button>
      </div>
      {confirming && (
        <ConfirmDialog
          title="Record this stock correction?"
          message={<>{product.name}: <strong>{change > 0 ? '+' : ''}{qty(change)}</strong> ({qty(product.quantity)} → {qty(product.quantity + change)}). Reason: {reason.trim()}</>}
          confirmLabel="Record"
          busy={saving}
          onConfirm={save}
          onCancel={() => setConfirming(false)}
        />
      )}
    </form>
  );
}

function CategoriesUnitsDialog({ meta, onClose, onChanged }: { meta: StockMeta; onClose: () => void; onChanged: () => void }) {
  const [catName, setCatName] = useState('');
  const [unitName, setUnitName] = useState('');
  const [unitAbbr, setUnitAbbr] = useState('');
  const [unitDecimals, setUnitDecimals] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title="Categories & units" subtitle="Switched-off items stay on existing products but cannot be chosen for new ones." onClose={onClose} labelledBy="cat-units-title" wide>
      <ErrorBox message={error} />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <section className="space-y-2">
          <h4 className="font-serif font-bold">Categories</h4>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (catName.trim()) void run(() => stockApi.createCategory({ name: catName.trim() }).then(() => setCatName(''))); }}>
            <input className={inputClass} placeholder="New category" value={catName} maxLength={100} onChange={(e) => setCatName(e.target.value)} aria-label="New category name" />
            <button type="submit" className={goldButton} disabled={busy || !catName.trim()}><Plus className="w-4 h-4" /> Add</button>
          </form>
          <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
            {meta.categories.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                <span className={c.isActive ? '' : 'text-[var(--text-muted)] line-through'}>{c.name} <span className="text-[var(--text-muted)] no-underline">· {c.products}</span></span>
                <button type="button" className="text-[11px] font-semibold text-[var(--gold-text)]" disabled={busy} onClick={() => void run(() => stockApi.updateCategory(c.id, { isActive: !c.isActive }))}>{c.isActive ? 'Switch off' : 'Switch on'}</button>
              </li>
            ))}
          </ul>
        </section>
        <section className="space-y-2">
          <h4 className="font-serif font-bold">Units of measurement</h4>
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (unitName.trim()) void run(() => stockApi.createUnit({ name: unitName.trim(), abbreviation: unitAbbr.trim() || null, allowsDecimals: unitDecimals }).then(() => { setUnitName(''); setUnitAbbr(''); setUnitDecimals(false); })); }}>
            <div className="flex gap-2">
              <input className={inputClass} placeholder="New unit, e.g. Tubes" value={unitName} maxLength={50} onChange={(e) => setUnitName(e.target.value)} aria-label="New unit name" />
              <input className={`${inputClass} w-24`} placeholder="Short" value={unitAbbr} maxLength={16} onChange={(e) => setUnitAbbr(e.target.value)} aria-label="Abbreviation" />
              <button type="submit" className={goldButton} disabled={busy || !unitName.trim()}><Plus className="w-4 h-4" /> Add</button>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs"><input type="checkbox" checked={unitDecimals} onChange={(e) => setUnitDecimals(e.target.checked)} /> Allows decimal quantities (like kg or liters)</label>
          </form>
          <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
            {meta.units.map((u) => (
              <li key={u.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                <span className={u.isActive ? '' : 'text-[var(--text-muted)] line-through'}>{u.name}{u.abbreviation ? ` (${u.abbreviation})` : ''}{u.allowsDecimals ? ' · decimals' : ''} <span className="text-[var(--text-muted)]">· {u.products}</span></span>
                <button type="button" className="text-[11px] font-semibold text-[var(--gold-text)]" disabled={busy} onClick={() => void run(() => stockApi.updateUnit(u.id, { isActive: !u.isActive }))}>{u.isActive ? 'Switch off' : 'Switch on'}</button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Dialog>
  );
}
