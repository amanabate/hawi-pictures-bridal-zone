import React, { useEffect, useState } from 'react';
import { Check, ClipboardList, Plus, Trash2, X } from 'lucide-react';
import { notifyDataChanged } from '@/lib/api-client';
import { addisToday, newRequestId, Product, qty, StockMeta, stockApi, Usage, UsageStatus } from '@/lib/stock';
import { birr, dateLabel } from '@/lib/employees';
import { cardClass, ConfirmDialog, Dialog, ErrorBox, goldButton, inputClass, labelClass, plainButton, Spinner } from '../employees/ui';
import { EmptyState } from '../portal/parts';
import { ProductPicker, UsageStatusPill } from './parts';
import { tabButton } from './hooks';

/** Stock usage: the owner records consumption, and reviews what employees reported. */
export default function UsageTab({ meta, onToast }: { meta: StockMeta | null; onToast: (m: string) => void }) {
  const [status, setStatus] = useState<UsageStatus | ''>('');
  const [employeeId, setEmployeeId] = useState('');
  const [reason, setReason] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Usage[] | null>(null);
  const [info, setInfo] = useState<{ total: number; hasMore: boolean; pending: number } | null>(null);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [recording, setRecording] = useState(false);
  const [rejecting, setRejecting] = useState<Usage | null>(null);
  const [approving, setApproving] = useState<Usage | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    stockApi.usages({ status, employeeId, reason, from, to, page })
      .then((r) => { if (!alive) return; setRows((prev) => (page === 1 ? r.data : [...(prev ?? []), ...r.data])); setInfo(r.meta); setError(''); })
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load usage.'));
    return () => { alive = false; };
  }, [status, employeeId, reason, from, to, page, reloadKey]);

  const refresh = () => { setPage(1); setReloadKey((k) => k + 1); notifyDataChanged(); };
  const filter = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };

  const approve = async () => {
    if (!approving) return;
    setBusy(true);
    try {
      await stockApi.approveUsage(approving.id);
      onToast(`Approved: ${qty(approving.quantity)} × ${approving.product.name}. Stock is updated.`);
      setApproving(null);
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not approve.');
      setApproving(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex gap-1 p-1 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)]" role="tablist" aria-label="Review status">
          {([['', 'All'], ['pending', `Waiting approval${info?.pending ? ` (${info.pending})` : ''}`], ['approved', 'Approved'], ['rejected', 'Rejected']] as Array<[UsageStatus | '', string]>).map(([id, label]) => (
            <button key={id || 'all'} type="button" role="tab" aria-selected={status === id} className={tabButton(status === id)} onClick={() => filter(setStatus)(id)}>{label}</button>
          ))}
        </div>
        <select className={`${inputClass} w-auto`} value={employeeId} onChange={(e) => filter(setEmployeeId)(e.target.value)} aria-label="Employee">
          <option value="">All employees</option>
          {meta?.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
        <select className={`${inputClass} w-auto`} value={reason} onChange={(e) => filter(setReason)(e.target.value)} aria-label="Reason">
          <option value="">All reasons</option>
          {meta?.reasons.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
        <input type="date" className={`${inputClass} w-auto`} value={from} onChange={(e) => filter(setFrom)(e.target.value)} aria-label="From" />
        <input type="date" className={`${inputClass} w-auto`} value={to} onChange={(e) => filter(setTo)(e.target.value)} aria-label="To" />
        <span className="flex-1" />
        <button type="button" className={goldButton} onClick={() => setRecording(true)} disabled={!meta}><Plus className="w-4 h-4" /> Record usage</button>
      </div>

      <ErrorBox message={error} />
      <div className={`${cardClass} overflow-hidden`}>
        {!rows ? <Spinner /> : rows.length === 0 ? (
          <EmptyState icon={ClipboardList} title="No stock usage here" hint="Record products used by the salon. Employees can also report what they used; their reports wait here for approval." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                <tr><th className="text-left py-2.5 px-4">Date</th><th className="text-left py-2.5 px-4">Product</th><th className="text-right py-2.5 px-4">Qty</th><th className="text-left py-2.5 px-4">Reason</th><th className="text-left py-2.5 px-4">Employee</th><th className="text-left py-2.5 px-4">Booking</th><th className="text-right py-2.5 px-4">Value</th><th className="text-left py-2.5 px-4">Status</th><th className="py-2.5 px-4" /></tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {rows.map((u) => (
                  <tr key={u.id} className={u.status === 'pending' ? 'bg-amber-500/5' : ''}>
                    <td className="py-2.5 px-4 whitespace-nowrap">{dateLabel(u.usageDate)}</td>
                    <td className="py-2.5 px-4 font-semibold">{u.product.name}{u.notes && <div className="font-normal text-[var(--text-muted)] max-w-56 truncate" title={u.notes}>{u.notes}</div>}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{qty(u.quantity)} {u.product.unit}</td>
                    <td className="py-2.5 px-4">{u.reasonLabel}</td>
                    <td className="py-2.5 px-4">{u.employee ? <>{u.employee.name}<div className="text-[var(--text-muted)]">{u.employee.roleLabel}</div></> : '—'}</td>
                    <td className="py-2.5 px-4">{u.booking ? <>{u.booking.code}<div className="text-[var(--text-muted)]">{u.booking.customerName}</div></> : '—'}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{u.value != null ? birr(u.value) : '—'}</td>
                    <td className="py-2.5 px-4">
                      <UsageStatusPill status={u.status} />
                      <div className="text-[10px] text-[var(--text-muted)] mt-0.5">{u.status === 'pending' ? `reported by ${u.reportedBy}` : `${u.reviewedBy ?? u.reportedBy}`}{u.rejectionReason ? `: ${u.rejectionReason}` : ''}</div>
                    </td>
                    <td className="py-2.5 px-4">
                      {u.status === 'pending' && (
                        <div className="flex gap-1 justify-end">
                          <button type="button" className={plainButton} onClick={() => setApproving(u)} aria-label={`Approve ${u.product.name}`}><Check className="w-3.5 h-3.5" /> Approve</button>
                          <button type="button" className={plainButton} onClick={() => setRejecting(u)} aria-label={`Reject ${u.product.name}`}><X className="w-3.5 h-3.5" /></button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {info?.hasMore && <div className="p-3 text-center border-t border-[var(--border)]"><button type="button" className={plainButton} onClick={() => setPage((p) => p + 1)}>Load more</button></div>}
      </div>

      {recording && meta && <UsageForm meta={meta} onClose={() => setRecording(false)} onSaved={(n) => { setRecording(false); refresh(); onToast(`Usage recorded (${n} product${n === 1 ? '' : 's'}). Stock is updated.`); }} />}
      {approving && (
        <ConfirmDialog
          title="Approve this usage?"
          message={<>{approving.employee?.name ?? approving.reportedBy} used <strong>{qty(approving.quantity)} {approving.product.unit} of {approving.product.name}</strong> ({approving.reasonLabel}). Stock goes down by that amount now.</>}
          confirmLabel="Approve"
          busy={busy}
          onConfirm={approve}
          onCancel={() => setApproving(null)}
        />
      )}
      {rejecting && <RejectDialog usage={rejecting} onClose={() => setRejecting(null)} onDone={() => { setRejecting(null); refresh(); onToast('Report rejected; the employee was notified.'); }} />}
    </div>
  );
}

function RejectDialog({ usage, onClose, onDone }: { usage: Usage; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) return setError('Give a reason for the employee.');
    setBusy(true);
    try {
      await stockApi.rejectUsage(usage.id, reason.trim());
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reject.');
      setBusy(false);
    }
  };
  return (
    <Dialog title="Reject usage report" subtitle={`${qty(usage.quantity)} × ${usage.product.name} by ${usage.employee?.name ?? usage.reportedBy}`} onClose={onClose} labelledBy="reject-usage-title">
      <form onSubmit={submit} className="space-y-3">
        <label className={labelClass} htmlFor="rj-reason">Reason</label>
        <textarea id="rj-reason" className={`${inputClass} min-h-20`} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={plainButton} onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50" disabled={busy}>{busy ? 'Saving…' : 'Reject'}</button>
        </div>
      </form>
    </Dialog>
  );
}

interface Line { key: string; product: Product | null; quantity: string }
const emptyLine = (): Line => ({ key: Math.random().toString(36).slice(2), product: null, quantity: '' });

function UsageForm({ meta, onClose, onSaved }: { meta: StockMeta; onClose: () => void; onSaved: (lines: number) => void }) {
  const [requestId] = useState(newRequestId);
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [employeeId, setEmployeeId] = useState('');
  const [reason, setReason] = useState(meta.reasons[0]?.value ?? 'general');
  const [date, setDate] = useState(addisToday());
  const [bookingCode, setBookingCode] = useState('');
  const [notes, setNotes] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const filled = lines.filter((l) => l.product);

  const check = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (filled.length === 0) return setError('Add at least one product.');
    if (new Set(filled.map((l) => l.product!.id)).size !== filled.length) return setError('Each product can appear once.');
    for (const l of filled) {
      const n = Number(l.quantity);
      if (!(n > 0)) return setError(`Enter the quantity used of ${l.product!.name}.`);
      if (!l.product!.unit?.allowsDecimals && !Number.isInteger(n)) return setError(`${l.product!.unit?.name} of ${l.product!.name} are counted in whole numbers.`);
      if (n > l.product!.quantity) return setError(`Only ${qty(l.product!.quantity)} of ${l.product!.name} in stock.`);
    }
    if (date > addisToday()) return setError('The date cannot be in the future.');
    setConfirming(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      await stockApi.createUsage({
        requestId, reason, usageDate: date, notes: notes.trim() || null, employeeId: employeeId ? Number(employeeId) : null,
        bookingId: bookingCode.trim() || null,
        items: filled.map((l) => ({ productId: l.product!.id, quantity: Number(l.quantity) }))
      });
      onSaved(filled.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record the usage.');
      setConfirming(false);
      setSaving(false);
    }
  };

  return (
    <Dialog title="Record stock usage" subtitle="Stock goes down at once. Quantities can never drop below zero." onClose={onClose} labelledBy="usage-form-title" wide>
      <form onSubmit={check} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className={labelClass} htmlFor="us-reason">Reason</label>
            <select id="us-reason" className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)}>
              {meta.reasons.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="us-emp">Employee responsible (optional)</label>
            <select id="us-emp" className={inputClass} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">—</option>
              {meta.employees.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.roleLabel}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="us-date">Date used</label>
            <input id="us-date" type="date" max={addisToday()} className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        {lines.map((l, n) => (
          <div key={l.key} className="grid grid-cols-12 gap-2 items-end">
            <div className="col-span-8 sm:col-span-9">
              <label className={labelClass}>Product {n + 1}</label>
              <ProductPicker value={l.product} onChange={(p) => update(l.key, { product: p })} />
            </div>
            <div className="col-span-3 sm:col-span-2">
              <label className={labelClass} htmlFor={`uq-${l.key}`}>Qty{l.product?.unit ? ` (${l.product.unit.abbreviation ?? l.product.unit.name})` : ''}</label>
              <input id={`uq-${l.key}`} type="number" min={0} step={l.product?.unit?.allowsDecimals ? '0.001' : '1'} className={`${inputClass} font-mono`} value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} />
            </div>
            <div className="col-span-1 pb-2">
              {lines.length > 1 && <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label={`Remove product ${n + 1}`} className="p-1 text-[var(--text-muted)] hover:text-red-600"><Trash2 className="w-4 h-4" /></button>}
            </div>
          </div>
        ))}
        <button type="button" className={plainButton} onClick={() => setLines((ls) => [...ls, emptyLine()])}><Plus className="w-4 h-4" /> Add another product</button>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className={labelClass} htmlFor="us-booking">Related booking code (optional)</label>
            <input id="us-booking" className={`${inputClass} font-mono`} maxLength={64} value={bookingCode} onChange={(e) => setBookingCode(e.target.value)} placeholder="HAWI-2026-0001" />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="us-notes">Notes (optional)</label>
            <input id="us-notes" className={inputClass} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={plainButton} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={goldButton} disabled={saving}>Review</button>
        </div>
      </form>
      {confirming && (
        <ConfirmDialog
          title="Record this usage?"
          message={<p>{filled.map((l) => `${qty(Number(l.quantity))} × ${l.product!.name}`).join(', ')} — {meta.reasons.find((r) => r.value === reason)?.label}{employeeId ? `, ${meta.employees.find((e) => String(e.id) === employeeId)?.name}` : ''}.</p>}
          confirmLabel="Record usage"
          busy={saving}
          onConfirm={save}
          onCancel={() => setConfirming(false)}
        />
      )}
    </Dialog>
  );
}
