import React, { useEffect, useState } from 'react';
import { Check, ClipboardList, ListChecks, Plus, Trash2, X } from 'lucide-react';
import { BookingPicker, CustomerPicker } from './pickers';
import CustomerUsageDialog from './CustomerUsageDialog';
import { notifyDataChanged } from '@/lib/api-client';
import { addisToday, BookingOption, CustomerOption, newRequestId, Product, qty, REASON_TYPE_LABEL, ReasonMovementType, StockMeta, stockApi, Usage, UsageStatus } from '@/lib/stock';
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
  const [managingReasons, setManagingReasons] = useState(false);
  const [customer, setCustomer] = useState<{ id: number; name: string } | null>(null);
  const [historyFor, setHistoryFor] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    stockApi.usages({ status, employeeId, customerId: customer?.id, reasonId: reason, from, to, page })
      .then((r) => { if (!alive) return; setRows((prev) => (page === 1 ? r.data : [...(prev ?? []), ...r.data])); setInfo(r.meta); setError(''); })
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load usage.'));
    return () => { alive = false; };
  }, [status, employeeId, customer, reason, from, to, page, reloadKey]);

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
          {meta?.reasons.map((r) => <option key={r.id} value={r.id}>{r.name}{r.isActive ? '' : ' (off)'}</option>)}
        </select>
        <div className="w-56"><CustomerPicker value={customer} onChange={(c) => { setCustomer(c ? { id: c.id, name: c.name } : null); setPage(1); }} /></div>
        {customer && <button type="button" className={plainButton} onClick={() => setHistoryFor(customer.id)}>Products used for {customer.name.split(' ')[0]}</button>}
        <input type="date" className={`${inputClass} w-auto`} value={from} onChange={(e) => filter(setFrom)(e.target.value)} aria-label="From" />
        <input type="date" className={`${inputClass} w-auto`} value={to} onChange={(e) => filter(setTo)(e.target.value)} aria-label="To" />
        <span className="flex-1" />
        <button type="button" className={plainButton} onClick={() => setManagingReasons(true)} disabled={!meta}><ListChecks className="w-4 h-4" /> Manage reasons</button>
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
                <tr><th className="text-left py-2.5 px-4">Date</th><th className="text-left py-2.5 px-4">Product</th><th className="text-right py-2.5 px-4">Qty</th><th className="text-left py-2.5 px-4">Reason</th><th className="text-left py-2.5 px-4">Employee</th><th className="text-left py-2.5 px-4">Bride / customer</th><th className="text-left py-2.5 px-4">Booking</th><th className="text-right py-2.5 px-4">Value</th><th className="text-left py-2.5 px-4">Status</th><th className="py-2.5 px-4" /></tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {rows.map((u) => (
                  <tr key={u.id} className={u.status === 'pending' ? 'bg-amber-500/5' : ''}>
                    <td className="py-2.5 px-4 whitespace-nowrap">{dateLabel(u.usageDate)}</td>
                    <td className="py-2.5 px-4 font-semibold">{u.product.name}{u.notes && <div className="font-normal text-[var(--text-muted)] max-w-56 truncate" title={u.notes}>{u.notes}</div>}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{qty(u.quantity)} {u.product.amountUnit}</td>
                    <td className="py-2.5 px-4">{u.reasonLabel}</td>
                    <td className="py-2.5 px-4">{u.employee ? <>{u.employee.name}<div className="text-[var(--text-muted)]">{u.employee.roleLabel}</div></> : '—'}<div className="text-[10px] text-[var(--text-muted)]">recorded by {u.reportedBy}</div></td>
                    <td className="py-2.5 px-4">{u.customer ? <button type="button" className="font-semibold text-[var(--gold-text)] hover:underline text-left" onClick={() => setHistoryFor(u.customer!.id)} title="Products used for this customer">{u.customer.name}</button> : '—'}</td>
                    <td className="py-2.5 px-4 font-mono">{u.booking?.code ?? '—'}</td>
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
      {historyFor !== null && <CustomerUsageDialog customerId={historyFor} onClose={() => setHistoryFor(null)} />}
      {managingReasons && meta && <ReasonsDialog meta={meta} onClose={() => setManagingReasons(false)} onChanged={() => notifyDataChanged()} />}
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
  const activeReasons = meta.reasons.filter((r) => r.isActive);
  const [reason, setReason] = useState(String(activeReasons[0]?.id ?? ''));
  const [date, setDate] = useState(addisToday());
  const [booking, setBooking] = useState<BookingOption | null>(null);
  const [customer, setCustomer] = useState<{ id: number; name: string } | null>(null);
  const reasonRow = activeReasons.find((r) => String(r.id) === reason);
  const needsCustomer = Boolean(reasonRow?.requiresCustomer);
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
    if (needsCustomer && !employeeId) return setError(`Choose the employee who used the products for ${reasonRow?.name}.`);
    if (needsCustomer && !customer) return setError(`Choose the bride/customer who received the ${reasonRow?.name}.`);
    setConfirming(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      await stockApi.createUsage({
        requestId, reasonId: Number(reason), usageDate: date, notes: notes.trim() || null, employeeId: employeeId ? Number(employeeId) : null,
        bookingId: booking?.id ?? null,
        customerId: customer?.id ?? null,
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
        {/* 1–2. Products and quantities */}
        {lines.map((l, n) => (
          <div key={l.key} className="grid grid-cols-12 gap-2 items-end">
            <div className="col-span-8 sm:col-span-9">
              <label className={labelClass}>Product {n + 1}</label>
              <ProductPicker value={l.product} onChange={(p) => update(l.key, { product: p })} />
            </div>
            <div className="col-span-3 sm:col-span-2">
              <label className={labelClass} htmlFor={`uq-${l.key}`}>Qty used{l.product?.unit ? ` (${l.product.unit.abbreviation ?? l.product.unit.name})` : ''}</label>
              <input id={`uq-${l.key}`} type="number" min={0} step={l.product?.unit?.allowsDecimals ? '0.001' : '1'} className={`${inputClass} font-mono`} value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} />
            </div>
            <div className="col-span-1 pb-2">
              {lines.length > 1 && <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label={`Remove product ${n + 1}`} className="p-1 text-[var(--text-muted)] hover:text-red-600"><Trash2 className="w-4 h-4" /></button>}
            </div>
          </div>
        ))}
        <button type="button" className={plainButton} onClick={() => setLines((ls) => [...ls, emptyLine()])}><Plus className="w-4 h-4" /> Add another product</button>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* 3. Who used it */}
          <div>
            <label className={labelClass} htmlFor="us-emp">Employee who used it {needsCustomer ? <span className="text-red-600">*</span> : '(optional)'}</label>
            <select id="us-emp" className={inputClass} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">—</option>
              {meta.employees.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.roleLabel}</option>)}
            </select>
          </div>
          {/* 4. For which bride/customer (and booking) */}
          <div>
            <span className={labelClass}>Bride / customer {needsCustomer ? <span className="text-red-600">*</span> : '(optional)'}</span>
            <CustomerPicker value={customer} onChange={(c: CustomerOption | null) => { setCustomer(c ? { id: c.id, name: c.name } : null); if (!c || (booking && booking.customerId !== c.id)) setBooking(null); }} />
          </div>
          <div>
            <span className={labelClass}>Related booking (optional)</span>
            <BookingPicker value={booking} customerId={customer?.id} onChange={(b) => { setBooking(b); if (b?.customerId) setCustomer({ id: b.customerId, name: b.customerName }); }} />
          </div>
          {/* 5. Why, and when */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass} htmlFor="us-reason">Reason</label>
              <select id="us-reason" className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)}>
                {activeReasons.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="us-date">Date used</label>
              <input id="us-date" type="date" max={addisToday()} className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="us-notes">Notes (optional)</label>
            <input id="us-notes" className={inputClass} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        {needsCustomer && <p className="text-[11px] text-[var(--text-muted)]">{reasonRow?.name} is a service: the employee and the bride/customer are required.</p>}
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={plainButton} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={goldButton} disabled={saving}>Review</button>
        </div>
      </form>
      {confirming && (
        <ConfirmDialog
          title="Record this usage?"
          message={<p>{filled.map((l) => `${qty(Number(l.quantity))} × ${l.product!.name}`).join(', ')} — {meta.reasons.find((r) => String(r.id) === reason)?.name}{employeeId ? `, used by ${meta.employees.find((e) => String(e.id) === employeeId)?.name}` : ''}{customer ? ` for ${customer.name}` : ''}{booking ? ` (${booking.code})` : ''}.</p>}
          confirmLabel="Record usage"
          busy={saving}
          onConfirm={save}
          onCancel={() => setConfirming(false)}
        />
      )}
    </Dialog>
  );
}

/** Usage reasons: add, rename, change what they mean for stock, switch off. */
function ReasonsDialog({ meta, onClose, onChanged }: { meta: StockMeta; onClose: () => void; onChanged: () => void }) {
  const [name, setName] = useState('');
  const [type, setType] = useState<ReasonMovementType>('usage');
  const [needsCustomer, setNeedsCustomer] = useState(false);
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      onChanged();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title="Usage reasons" subtitle="Reasons appear on the usage forms. Switched-off reasons stay on old records." onClose={onClose} labelledBy="reasons-title" wide>
      <ErrorBox message={error} />
      <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => { e.preventDefault(); if (name.trim() && (await run(() => stockApi.createReason({ name: name.trim(), movementType: type, requiresCustomer: needsCustomer })))) setName(''); }}>
        <div className="flex-1 min-w-48">
          <label className={labelClass} htmlFor="rs-name">New reason</label>
          <input id="rs-name" className={inputClass} maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bridal trial" />
        </div>
        <div>
          <label className={labelClass} htmlFor="rs-type">Counts as</label>
          <select id="rs-type" className={inputClass} value={type} onChange={(e) => setType(e.target.value as ReasonMovementType)}>
            {(Object.keys(REASON_TYPE_LABEL) as ReasonMovementType[]).map((t) => <option key={t} value={t}>{REASON_TYPE_LABEL[t]}</option>)}
          </select>
        </div>
        <label className="inline-flex items-center gap-1.5 text-xs pb-2"><input type="checkbox" checked={needsCustomer} onChange={(e) => setNeedsCustomer(e.target.checked)} /> Needs bride/customer</label>
        <button type="submit" className={goldButton} disabled={busy || !name.trim()}><Plus className="w-4 h-4" /> Add</button>
      </form>
      <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
        {meta.reasons.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
            {editing?.id === r.id ? (
              <form className="flex gap-2 flex-1" onSubmit={async (e) => { e.preventDefault(); if (await run(() => stockApi.updateReason(r.id, { name: editing.name.trim() }))) setEditing(null); }}>
                <input className={inputClass} value={editing.name} maxLength={100} onChange={(e) => setEditing({ id: r.id, name: e.target.value })} aria-label="Reason name" autoFocus />
                <button type="submit" className={plainButton} disabled={busy}>Save</button>
              </form>
            ) : (
              <span className={r.isActive ? 'font-semibold' : 'text-[var(--text-muted)] line-through'}>{r.name}</span>
            )}
            <span className="flex items-center gap-2">
              <select className={`${inputClass} w-auto py-1`} value={r.movementType} disabled={busy} onChange={(e) => void run(() => stockApi.updateReason(r.id, { movementType: e.target.value as ReasonMovementType }))} aria-label={`What ${r.name} counts as`}>
                {(Object.keys(REASON_TYPE_LABEL) as ReasonMovementType[]).map((t) => <option key={t} value={t}>{REASON_TYPE_LABEL[t]}</option>)}
              </select>
              <label className="inline-flex items-center gap-1 text-[11px]" title="The employee and the bride/customer are required for this reason">
                <input type="checkbox" checked={r.requiresCustomer} disabled={busy} onChange={(e) => void run(() => stockApi.updateReason(r.id, { requiresCustomer: e.target.checked }))} /> Needs customer
              </label>
              {editing?.id !== r.id && <button type="button" className="text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text)]" onClick={() => setEditing({ id: r.id, name: r.name })}>Rename</button>}
              <button type="button" className="text-[11px] font-semibold text-[var(--gold-text)]" disabled={busy} onClick={() => void run(() => stockApi.updateReason(r.id, { isActive: !r.isActive }))}>{r.isActive ? 'Switch off' : 'Switch on'}</button>
            </span>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
