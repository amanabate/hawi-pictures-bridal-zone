import React, { useEffect, useState } from 'react';
import { Plus, Undo2, Users } from 'lucide-react';
import { notifyDataChanged } from '@/lib/api-client';
import { Holding, newRequestId, qty, StockMeta, stockApi, StockReturn } from '@/lib/stock';
import { dateLabel } from '@/lib/employees';
import { cardClass, Dialog, ErrorBox, goldButton, inputClass, labelClass, plainButton, Spinner } from '../employees/ui';
import { EmptyState } from '../portal/parts';
import { tabButton } from './hooks';

/**
 * Stock Returns: an employee hands products back. Store stock goes up; what they hold goes down.
 * Also shows what every employee holds now.
 */
export default function ReturnsTab({ meta, onToast }: { meta: StockMeta | null; onToast: (m: string) => void }) {
  const [view, setView] = useState<'returns' | 'held'>('returns');
  const [employeeId, setEmployeeId] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ rows: StockReturn[]; total: number; lastPage: number } | null>(null);
  const [held, setHeld] = useState<Holding[] | null>(null);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [recording, setRecording] = useState<{ employeeId?: number; productId?: number } | null>(null);

  useEffect(() => {
    let alive = true;
    stockApi.returns({ employeeId, page })
      .then((r) => { if (alive) { setData({ rows: r.data, total: r.meta.total, lastPage: r.meta.lastPage }); setError(''); } })
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load returns.'));
    stockApi.holdings(employeeId ? Number(employeeId) : null).then((h) => alive && setHeld(h)).catch(() => undefined);
    return () => { alive = false; };
  }, [employeeId, page, reloadKey]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex gap-1 p-1 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)]" role="tablist" aria-label="Show">
          <button type="button" role="tab" aria-selected={view === 'returns'} className={tabButton(view === 'returns')} onClick={() => setView('returns')}>Returns</button>
          <button type="button" role="tab" aria-selected={view === 'held'} className={tabButton(view === 'held')} onClick={() => setView('held')}>Held by employees</button>
        </div>
        <select className={`${inputClass} w-auto`} value={employeeId} onChange={(e) => { setEmployeeId(e.target.value); setPage(1); }} aria-label="Employee">
          <option value="">All employees</option>
          {meta?.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
        <span className="flex-1" />
        <button type="button" className={goldButton} onClick={() => setRecording({ employeeId: employeeId ? Number(employeeId) : undefined })} disabled={!meta}><Plus className="w-4 h-4" /> Record return</button>
      </div>

      <ErrorBox message={error} />
      {view === 'returns' ? (
        <div className={`${cardClass} overflow-hidden`}>
          {!data ? <Spinner /> : data.rows.length === 0 ? (
            <EmptyState icon={Undo2} title="No returns yet" hint="When an employee brings products back, record it here. They go back into the store." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                  <tr><th className="text-left py-2.5 px-4">Date</th><th className="text-left py-2.5 px-4">Employee</th><th className="text-left py-2.5 px-4">Product</th><th className="text-right py-2.5 px-4">Quantity</th><th className="text-left py-2.5 px-4">Reason</th><th className="text-left py-2.5 px-4">Recorded by</th></tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {data.rows.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 px-4 whitespace-nowrap">{dateLabel(r.date)}</td>
                      <td className="py-2.5 px-4 font-semibold">{r.employee.name}</td>
                      <td className="py-2.5 px-4">{r.product.name}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">{qty(r.quantity)} <span className="font-sans font-normal text-[var(--text-muted)]">{r.product.amountUnit}</span></td>
                      <td className="py-2.5 px-4 text-[var(--text-muted)]">{r.reason ?? '—'}</td>
                      <td className="py-2.5 px-4">{r.recordedBy ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data && data.lastPage > 1 && (
            <div className="flex items-center justify-center gap-2 text-xs p-3 border-t border-[var(--border)]">
              <button type="button" className={plainButton} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
              <span className="text-[var(--text-muted)]">Page {page} of {data.lastPage}</span>
              <button type="button" className={plainButton} disabled={page >= data.lastPage} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          )}
        </div>
      ) : (
        <div className={`${cardClass} overflow-hidden`}>
          {!held ? <Spinner /> : held.length === 0 ? (
            <EmptyState icon={Users} title="No employee is holding products" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                  <tr><th className="text-left py-2.5 px-4">Employee</th><th className="text-left py-2.5 px-4">Product</th><th className="text-right py-2.5 px-4">Received</th><th className="text-right py-2.5 px-4">Returned</th><th className="text-right py-2.5 px-4">Holding now</th><th className="text-left py-2.5 px-4">Last given</th><th className="py-2.5 px-4"><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {held.map((h) => (
                    <tr key={`${h.employeeId}-${h.productId}`}>
                      <td className="py-2.5 px-4 font-semibold">{h.employeeName}</td>
                      <td className="py-2.5 px-4">{h.productName}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{qty(h.received)}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{qty(h.returned)}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">{qty(h.held)} <span className="font-sans font-normal text-[var(--text-muted)]">{h.amountUnit}</span></td>
                      <td className="py-2.5 px-4 whitespace-nowrap">{dateLabel(h.lastGiven)}</td>
                      <td className="py-2.5 px-4 text-right"><button type="button" className={plainButton} onClick={() => setRecording({ employeeId: h.employeeId, productId: h.productId })}><Undo2 className="w-3.5 h-3.5" /> Return</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {recording && meta && (
        <ReturnForm meta={meta} initial={recording} onClose={() => setRecording(null)} onSaved={(r) => {
          setRecording(null);
          setPage(1);
          setReloadKey((k) => k + 1);
          notifyDataChanged();
          onToast(`${r.employee.name} returned ${qty(r.quantity)} ${r.product.amountUnit ?? ''} ${r.product.name}. It is back in the store.`);
        }} />
      )}
    </div>
  );
}

/** Employee, product (from what they hold), quantity; reason optional. The date is today. */
function ReturnForm({ meta, initial, onClose, onSaved }: { meta: StockMeta; initial: { employeeId?: number; productId?: number }; onClose: () => void; onSaved: (r: StockReturn) => void }) {
  const [requestId] = useState(newRequestId);
  const [employeeId, setEmployeeId] = useState(initial.employeeId ? String(initial.employeeId) : '');
  const [productId, setProductId] = useState(initial.productId ? String(initial.productId) : '');
  const [holdings, setHoldings] = useState<Holding[] | null>(null);
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const chosen = holdings?.find((h) => String(h.productId) === productId) ?? null;

  useEffect(() => {
    if (!employeeId) return;
    let alive = true;
    stockApi.holdings(Number(employeeId)).then((h) => {
      if (!alive) return;
      setHoldings(h);
      setProductId((p) => (h.some((x) => String(x.productId) === p) ? p : h.length === 1 ? String(h[0].productId) : ''));
    }).catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load what they hold.'));
    return () => { alive = false; };
  }, [employeeId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!employeeId) return setError('Choose the employee.');
    if (!chosen) return setError('Choose the product they are returning.');
    const n = Number(quantity);
    if (!(n > 0)) return setError('Enter the quantity.');
    if (n > chosen.held) return setError(`They hold only ${qty(chosen.held)} ${chosen.amountUnit ?? ''} of ${chosen.productName}.`);
    setSaving(true);
    try {
      onSaved(await stockApi.createReturn({ requestId, employeeId: Number(employeeId), productId: chosen.productId, quantity: n, reason: reason.trim() || null }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
      setSaving(false);
    }
  };

  return (
    <Dialog title="Record a return" subtitle="The products go back into the store. Today's date is used." onClose={onClose} labelledBy="return-title">
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className={labelClass} htmlFor="rt-emp">Employee</label>
          <select id="rt-emp" className={inputClass} value={employeeId} onChange={(e) => { setHoldings(null); setEmployeeId(e.target.value); }}>
            <option value="">Choose…</option>
            {meta.employees.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.roleLabel}</option>)}
          </select>
        </div>
        {employeeId && (
          holdings === null ? <Spinner /> : holdings.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">This employee is not holding any products.</p>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className={labelClass} htmlFor="rt-product">Product</label>
                <select id="rt-product" className={inputClass} value={productId} onChange={(e) => setProductId(e.target.value)}>
                  <option value="">Choose…</option>
                  {holdings.map((h) => <option key={h.productId} value={h.productId}>{h.productName} · holds {qty(h.held)} {h.amountUnit ?? ''}</option>)}
                </select>
              </div>
              <div>
                <label className={labelClass} htmlFor="rt-qty">Quantity</label>
                <input id="rt-qty" type="number" min={0} step="any" inputMode="decimal" className={`${inputClass} font-mono`} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
              </div>
            </div>
          )
        )}
        <div>
          <label className={labelClass} htmlFor="rt-reason">Reason (optional)</label>
          <input id="rt-reason" className={inputClass} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Not needed" />
        </div>
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={plainButton} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={goldButton} disabled={saving || !holdings?.length}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Dialog>
  );
}
