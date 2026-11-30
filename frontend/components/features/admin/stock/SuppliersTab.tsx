import React, { useEffect, useState } from 'react';
import { Pencil, Phone, Plus, Search, Truck } from 'lucide-react';
import { notifyDataChanged } from '@/lib/api-client';
import { qty, stockApi, Supplier, SupplierDetail } from '@/lib/stock';
import { birr, dateLabel } from '@/lib/employees';
import { isValidLocalMobile, toLocalMobileDigits } from '@/lib/phone';
import { cardClass, Dialog, ErrorBox, goldButton, inputClass, labelClass, plainButton, Spinner } from '../employees/ui';
import { EmptyState } from '../portal/parts';

export default function SuppliersTab({ onToast }: { onToast: (m: string) => void }) {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<Supplier[] | null>(null);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState<Supplier | 'new' | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setQuery(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let alive = true;
    stockApi.suppliers({ search: query, status: 'all' }).then((d) => { if (alive) { setRows(d); setError(''); } })
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load suppliers.'));
    return () => { alive = false; };
  }, [query, reloadKey]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-48 max-w-sm">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
          <input className={`${inputClass} pl-9`} placeholder="Search name, phone or email" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search suppliers" />
        </div>
        <span className="flex-1" />
        <button type="button" className={goldButton} onClick={() => setEditing('new')}><Plus className="w-4 h-4" /> Add supplier</button>
      </div>
      <ErrorBox message={error} />
      <div className={`${cardClass} overflow-hidden`}>
        {!rows ? <Spinner /> : rows.length === 0 ? (
          <EmptyState icon={Truck} title={query ? 'No supplier matches' : 'No suppliers yet'} hint="Add the companies or people you buy stock from; purchases link to them." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                <tr><th className="text-left py-2.5 px-4">Supplier</th><th className="text-left py-2.5 px-4">Contact</th><th className="text-right py-2.5 px-4">Purchases</th><th className="text-right py-2.5 px-4">Total bought</th><th className="text-left py-2.5 px-4">Last purchase</th><th className="text-left py-2.5 px-4">Status</th></tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {rows.map((s) => (
                  <tr key={s.id} className="hover:bg-[var(--card-subtle)] cursor-pointer" onClick={() => setOpenId(s.id)}>
                    <td className="py-2.5 px-4 font-semibold">{s.name}{s.contactPerson && <div className="font-normal text-[var(--text-muted)]">{s.contactPerson}</div>}</td>
                    <td className="py-2.5 px-4">{s.phone && <div className="font-mono">{s.phone}</div>}{s.email && <div className="text-[var(--text-muted)]">{s.email}</div>}</td>
                    <td className="py-2.5 px-4 text-right tabular-nums">{s.purchasesCount}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{birr(s.totalPurchased)}</td>
                    <td className="py-2.5 px-4">{s.lastPurchaseDate ? dateLabel(s.lastPurchaseDate) : '—'}</td>
                    <td className="py-2.5 px-4">{s.isActive ? 'Active' : <span className="text-[var(--text-muted)]">Inactive</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <SupplierForm existing={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={(s, created) => {
          setEditing(null);
          setReloadKey((k) => k + 1);
          notifyDataChanged();
          onToast(created ? `${s.name} added.` : `${s.name} saved.`);
        }} />
      )}
      {openId !== null && !editing && <SupplierDialog id={openId} onClose={() => setOpenId(null)} onEdit={(s) => setEditing(s)} />}
    </div>
  );
}

function SupplierForm({ existing, onClose, onSaved }: { existing: Supplier | null; onClose: () => void; onSaved: (s: Supplier, created: boolean) => void }) {
  const [f, setF] = useState({
    name: existing?.name ?? '', contactPerson: existing?.contactPerson ?? '', phone: existing?.phone ?? '', email: existing?.email ?? '',
    address: existing?.address ?? '', notes: existing?.notes ?? '', isActive: existing?.isActive ?? true
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!f.name.trim()) return setError('Enter the supplier name.');
    if (f.phone && !isValidLocalMobile(f.phone)) return setError('Enter a valid Ethiopian mobile number (09…) or leave it empty.');
    setSaving(true);
    try {
      const body = { name: f.name.trim(), contactPerson: f.contactPerson.trim() || null, phone: f.phone || null, email: f.email.trim() || null, address: f.address.trim() || null, notes: f.notes.trim() || null, isActive: f.isActive };
      onSaved(existing ? await stockApi.updateSupplier(existing.id, body) : await stockApi.createSupplier(body), !existing);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
      setSaving(false);
    }
  };
  return (
    <Dialog title={existing ? `Edit ${existing.name}` : 'Add supplier'} onClose={onClose} labelledBy="supplier-form-title">
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className={labelClass} htmlFor="sf-name">Company or person name</label>
          <input id="sf-name" className={inputClass} maxLength={255} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelClass} htmlFor="sf-contact">Contact person</label>
            <input id="sf-contact" className={inputClass} maxLength={255} value={f.contactPerson} onChange={(e) => setF({ ...f, contactPerson: e.target.value })} />
          </div>
          <div>
            <label className={labelClass} htmlFor="sf-phone">Phone</label>
            <input id="sf-phone" type="tel" inputMode="numeric" className={`${inputClass} font-mono`} value={f.phone} onChange={(e) => setF({ ...f, phone: toLocalMobileDigits(e.target.value) })} placeholder="09xxxxxxxx" />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="sf-email">Email</label>
            <input id="sf-email" type="email" className={inputClass} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="sf-address">Address</label>
            <input id="sf-address" className={inputClass} maxLength={500} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="sf-notes">Notes</label>
            <textarea id="sf-notes" className={`${inputClass} min-h-14`} maxLength={2000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
          </div>
        </div>
        {existing && <label className="inline-flex items-center gap-1.5 text-xs"><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /> Active (can be chosen on new purchases)</label>}
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={plainButton} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={goldButton} disabled={saving}>{saving ? 'Saving…' : existing ? 'Save' : 'Add supplier'}</button>
        </div>
      </form>
    </Dialog>
  );
}

function SupplierDialog({ id, onClose, onEdit }: { id: number; onClose: () => void; onEdit: (s: Supplier) => void }) {
  const [s, setS] = useState<SupplierDetail | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    stockApi.supplier(id).then(setS).catch((err) => setError(err instanceof Error ? err.message : 'Could not load the supplier.'));
  }, [id]);
  return (
    <Dialog title={s?.name ?? 'Supplier'} subtitle={s ? `${s.purchasesCount} purchase${s.purchasesCount === 1 ? '' : 's'} · ${birr(s.totalPurchased)} in total` : undefined} onClose={onClose} labelledBy="supplier-title" wide>
      <ErrorBox message={error} />
      {!s ? (!error && <Spinner />) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {s.phone && <a href={`tel:${s.phone}`} className={plainButton}><Phone className="w-3.5 h-3.5" /> {s.phone}</a>}
            {s.email && <a href={`mailto:${s.email}`} className={plainButton}>{s.email}</a>}
            {s.address && <span className="text-[var(--text-muted)]">{s.address}</span>}
            <span className="flex-1" />
            <button type="button" className={plainButton} onClick={() => onEdit(s)}><Pencil className="w-3.5 h-3.5" /> Edit</button>
          </div>
          {s.notes && <p className="text-xs text-[var(--text-muted)] whitespace-pre-line">{s.notes}</p>}
          <h4 className="font-serif font-bold">Purchase history</h4>
          {s.purchaseHistory.length === 0 ? <p className="text-xs text-[var(--text-muted)]">No purchases from this supplier yet.</p> : (
            <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
              <table className="w-full text-xs">
                <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                  <tr><th className="text-left py-2 px-3">Date</th><th className="text-left py-2 px-3">Invoice</th><th className="text-left py-2 px-3">Products</th><th className="text-right py-2 px-3">Total</th></tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {s.purchaseHistory.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2 px-3 whitespace-nowrap">{dateLabel(p.purchaseDate)}</td>
                      <td className="py-2 px-3 font-mono">{p.reference ?? '—'}</td>
                      <td className="py-2 px-3">{p.items.map((i) => `${qty(i.quantity)} × ${i.productName}`).join(', ')}</td>
                      <td className="py-2 px-3 text-right font-mono">{birr(p.totalCost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {s.productsSupplied.length > 0 && (
            <p className="text-xs text-[var(--text-muted)]">Usual supplier of: {s.productsSupplied.map((p) => p.name).join(', ')}</p>
          )}
        </>
      )}
    </Dialog>
  );
}
