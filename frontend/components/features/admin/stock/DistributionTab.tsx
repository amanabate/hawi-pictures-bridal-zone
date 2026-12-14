import React, { useEffect, useState } from 'react';
import { Plus, Search, Send } from 'lucide-react';
import { notifyDataChanged } from '@/lib/api-client';
import { BookingOption, Distribution, newRequestId, Product, qty, StockMeta, stockApi } from '@/lib/stock';
import { dateLabel } from '@/lib/employees';
import { cardClass, Dialog, ErrorBox, goldButton, inputClass, labelClass, plainButton, Spinner } from '../employees/ui';
import { EmptyState } from '../portal/parts';
import { ProductPicker } from './parts';
import { BookingPicker, CustomerPicker } from './pickers';

/**
 * Stock Distribution: give products to an employee. Store stock goes down at once and the employee
 * sees it in My Stock. No approval step.
 */
export default function DistributionTab({ meta, onToast }: { meta: StockMeta | null; onToast: (m: string) => void }) {
  const [employeeId, setEmployeeId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ rows: Distribution[]; total: number; lastPage: number } | null>(null);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [giving, setGiving] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let alive = true;
    stockApi.distributions({ employeeId, from, to, search: query, page })
      .then((r) => { if (alive) { setData({ rows: r.data, total: r.meta.total, lastPage: r.meta.lastPage }); setError(''); } })
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load distributions.'));
    return () => { alive = false; };
  }, [employeeId, from, to, query, page, reloadKey]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="relative min-w-48 flex-1 max-w-xs">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
          <input className={`${inputClass} pl-9`} placeholder="Product, employee or customer" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search distributions" />
        </div>
        <select className={`${inputClass} w-auto`} value={employeeId} onChange={(e) => { setEmployeeId(e.target.value); setPage(1); }} aria-label="Employee">
          <option value="">All employees</option>
          {meta?.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
        <input type="date" className={`${inputClass} w-auto`} value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} aria-label="From" />
        <input type="date" className={`${inputClass} w-auto`} value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} aria-label="To" />
        <span className="flex-1" />
        <button type="button" className={goldButton} onClick={() => setGiving(true)} disabled={!meta}><Plus className="w-4 h-4" /> Give products</button>
      </div>

      <ErrorBox message={error} />
      <div className={`${cardClass} overflow-hidden`}>
        {!data ? <Spinner /> : data.rows.length === 0 ? (
          <EmptyState icon={Send} title="Nothing given out yet" hint="Use Give products to hand products to an employee. They will see them in My Stock." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="text-left py-2.5 px-4">Date</th>
                  <th className="text-left py-2.5 px-4">Employee</th>
                  <th className="text-left py-2.5 px-4">Product</th>
                  <th className="text-right py-2.5 px-4">Quantity</th>
                  <th className="text-left py-2.5 px-4">Bride / customer</th>
                  <th className="text-left py-2.5 px-4">Given by</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {data.rows.map((d) => (
                  <tr key={d.id}>
                    <td className="py-2.5 px-4 whitespace-nowrap">{dateLabel(d.usageDate)}</td>
                    <td className="py-2.5 px-4 font-semibold">{d.employee?.name ?? '—'}<div className="font-normal text-[var(--text-muted)]">{d.employee?.roleLabel}</div></td>
                    <td className="py-2.5 px-4">{d.product.name}{d.notes && <div className="text-[var(--text-muted)] max-w-56 truncate" title={d.notes}>{d.notes}</div>}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">{qty(d.quantity)} <span className="font-sans font-normal text-[var(--text-muted)]">{d.product.amountUnit}</span></td>
                    <td className="py-2.5 px-4">{d.customer?.name ?? d.booking?.customerName ?? '—'}{d.booking && <div className="font-mono text-[var(--text-muted)]">{d.booking.code}</div>}</td>
                    <td className="py-2.5 px-4">{d.reportedBy ?? '—'}</td>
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
          <span className="text-[var(--text-muted)]">Page {page} of {data.lastPage}</span>
          <button type="button" className={plainButton} disabled={page >= data.lastPage} onClick={() => setPage((p) => p + 1)}>Next</button>
        </div>
      )}

      {giving && meta && (
        <DistributeForm meta={meta} onClose={() => setGiving(false)} onSaved={(d, again) => {
          if (!again) setGiving(false);
          setPage(1);
          setReloadKey((k) => k + 1);
          notifyDataChanged();
          onToast(`${qty(d.quantity)} ${d.product.amountUnit ?? ''} ${d.product.name} given to ${d.employee?.name}.`);
        }} />
      )}
    </div>
  );
}

/** Employee, product, quantity (required); bride/customer, booking, notes (optional). The date is today. */
function DistributeForm({ meta, onClose, onSaved }: { meta: StockMeta; onClose: () => void; onSaved: (d: Distribution, again: boolean) => void }) {
  const [requestId, setRequestId] = useState(newRequestId);
  const [employeeId, setEmployeeId] = useState('');
  const [product, setProduct] = useState<Product | null>(null);
  const [quantity, setQuantity] = useState('');
  const [customer, setCustomer] = useState<{ id: number; name: string } | null>(null);
  const [booking, setBooking] = useState<BookingOption | null>(null);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [productKey, setProductKey] = useState(0);

  const submit = async (again: boolean) => {
    setError('');
    if (!employeeId) return setError('Choose the employee.');
    if (!product) return setError('Choose the product.');
    const n = Number(quantity);
    if (!(n > 0)) return setError('Enter the quantity.');
    if (n > product.quantity) return setError(`Only ${qty(product.quantity)} ${product.amountUnit} of ${product.name} in the store.`);
    setSaving(true);
    try {
      const d = await stockApi.distribute({
        requestId, employeeId: Number(employeeId), productId: product.id, quantity: n,
        customerId: customer?.id ?? null, bookingId: booking?.id ?? null, notes: notes.trim() || null
      });
      onSaved(d, again);
      if (again) {
        // same employee and customer; next product
        setRequestId(newRequestId());
        setProduct(null);
        setQuantity('');
        setNotes('');
        setProductKey((k) => k + 1);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog title="Give products to an employee" subtitle="Store stock goes down now, and the employee sees it in My Stock. Today's date is used." onClose={onClose} labelledBy="distribute-title">
      <form onSubmit={(e) => { e.preventDefault(); void submit(false); }} className="space-y-3">
        <div>
          <label className={labelClass} htmlFor="ds-emp">Employee <span className="text-red-600" aria-hidden="true">*</span></label>
          <select id="ds-emp" className={inputClass} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} autoFocus>
            <option value="">Choose…</option>
            {meta.employees.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.roleLabel}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">
            <span className={labelClass}>Product <span className="text-red-600" aria-hidden="true">*</span></span>
            <ProductPicker key={productKey} value={product} onChange={setProduct} />
          </div>
          <div>
            <label className={labelClass} htmlFor="ds-qty">Quantity <span className="text-red-600" aria-hidden="true">*</span></label>
            <input id="ds-qty" type="number" min={0} step="any" inputMode="decimal" className={`${inputClass} font-mono`} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </div>
        </div>
        {product && Number(quantity) > 0 && Number(quantity) <= product.quantity && (
          <p className="text-xs text-[var(--text-muted)]">Store: {qty(product.quantity)} → <strong className="text-[var(--text)]">{qty(product.quantity - Number(quantity))}</strong> {product.amountUnit}</p>
        )}
        <details className="rounded-xl border border-[var(--border)] px-3 py-2" open={Boolean(customer || booking || notes)}>
          <summary className="text-xs font-semibold cursor-pointer text-[var(--text-muted)]">Bride / customer, booking, notes (optional)</summary>
          <div className="space-y-3 pt-3">
            <div>
              <span className={labelClass}>Bride / customer</span>
              <CustomerPicker value={customer} onChange={(c) => { setCustomer(c ? { id: c.id, name: c.name } : null); if (!c || (booking && booking.customerId !== c.id)) setBooking(null); }} />
            </div>
            <div>
              <span className={labelClass}>Booking</span>
              <BookingPicker value={booking} customerId={customer?.id} onChange={(b) => { setBooking(b); if (b?.customerId) setCustomer({ id: b.customerId, name: b.customerName }); }} />
            </div>
            <div>
              <label className={labelClass} htmlFor="ds-notes">Notes</label>
              <input id="ds-notes" className={inputClass} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </div>
        </details>
        <ErrorBox message={error} />
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={plainButton} onClick={onClose} disabled={saving}>Close</button>
          <button type="button" className={plainButton} onClick={() => void submit(true)} disabled={saving}>Save & add another</button>
          <button type="submit" className={goldButton} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Dialog>
  );
}
