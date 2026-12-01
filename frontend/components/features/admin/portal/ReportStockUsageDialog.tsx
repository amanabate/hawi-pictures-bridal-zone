import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Send, Trash2 } from 'lucide-react';
import { addisToday, myStockApi, newRequestId, qty, Usage } from '@/lib/stock';
import { meApi } from '@/lib/portal';
import { dateLabel } from '@/lib/employees';
import { Dialog, ErrorBox, goldButton, inputClass, labelClass, plainButton, Spinner } from '../employees/ui';
import { UsageStatusPill } from '../stock/parts';

type MyProduct = Awaited<ReturnType<typeof myStockApi.products>>[number];

/** The reason most likely for each job, when the studio has a reason with that name. */
const DEFAULT_REASON: Record<string, string> = { makeup_artist: 'makeup service', camera_man: 'photography', cleaner: 'cleaning', receptionist: 'general salon usage' };

/**
 * An employee reports products they used (or found damaged). The report waits for the owner's approval;
 * the employee never changes stock directly and cannot delete a report.
 */
export default function ReportStockUsageDialog({ job, bookingCode, onClose, onSent }: {
  job: string | null;
  bookingCode?: string;
  onClose: () => void;
  onSent: (message: string) => void;
}) {
  const [requestId] = useState(newRequestId);
  const [products, setProducts] = useState<MyProduct[] | null>(null);
  const [mine, setMine] = useState<Usage[] | null>(null);
  const [lines, setLines] = useState<Array<{ key: string; productId: string; quantity: string }>>([{ key: 'l0', productId: '', quantity: '1' }]);
  const [reasons, setReasons] = useState<Array<{ id: number; name: string; requiresCustomer: boolean }>>([]);
  // Camera men and makeup artists name the bride through one of their own assigned bookings.
  const [myBookings, setMyBookings] = useState<Array<{ id: string; label: string }>>([]);
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(addisToday());
  const [booking, setBooking] = useState(bookingCode ?? '');
  const reasonRow = reasons.find((r) => String(r.id) === reason);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    myStockApi.products().then(setProducts).catch((err) => setError(err instanceof Error ? err.message : 'Could not load products.'));
    myStockApi.usages().then(setMine).catch(() => setMine([]));
    if (job === 'camera_man' || job === 'makeup_artist') {
      meApi.assignments('all').then((list) => setMyBookings(list
        .filter((a) => !['cancelled', 'rejected', 'expired'].includes(a.booking.status))
        .map((a) => ({ id: a.booking.id, label: `${a.booking.customerName} · ${a.booking.bookingCode} · ${a.booking.eventDate}` })))).catch(() => setMyBookings([]));
    }
    myStockApi.reasons().then((list) => {
      setReasons(list);
      const preferred = list.find((r) => r.name.toLowerCase() === DEFAULT_REASON[job ?? '']) ?? list[0];
      if (preferred) setReason(String(preferred.id));
    }).catch(() => setReasons([]));
  }, [job]);

  const byId = useMemo(() => new Map((products ?? []).map((p) => [String(p.id), p])), [products]);
  const update = (key: string, patch: Partial<(typeof lines)[number]>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const filled = lines.filter((l) => l.productId);
    if (filled.length === 0) return setError('Choose at least one product.');
    if (!reason) return setError('Choose a reason.');
    if (reasonRow?.requiresCustomer && !booking.trim()) return setError(`Choose the bride's booking for ${reasonRow.name}.`);
    if (new Set(filled.map((l) => l.productId)).size !== filled.length) return setError('Each product can appear once; add the quantities together.');
    for (const l of filled) {
      const p = byId.get(l.productId)!;
      const n = Number(l.quantity);
      if (!(n > 0)) return setError(`Enter how much ${p.name} you used.`);
      if (!p.allowsDecimals && !Number.isInteger(n)) return setError(`${p.unit} of ${p.name} are counted in whole numbers.`);
    }
    setSaving(true);
    try {
      await myStockApi.report({
        requestId, reasonId: Number(reason), usageDate: date, bookingId: booking.trim() || null, notes: notes.trim() || null,
        items: filled.map((l) => ({ productId: Number(l.productId), quantity: Number(l.quantity) }))
      });
      onSent(`Reported ${filled.length} product${filled.length === 1 ? '' : 's'}. The studio owner will review it.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the report.');
      setSaving(false);
    }
  };

  return (
    <Dialog title="Report products used" subtitle="Tell the studio what you used. The owner approves it, then the stock is updated." onClose={onClose} labelledBy="report-usage-title" wide>
      {!products ? (error ? <ErrorBox message={error} /> : <Spinner />) : products.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)]">No products are registered yet.</p>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          {lines.map((l, n) => (
            <div key={l.key} className="grid grid-cols-12 gap-2 items-end">
              <div className="col-span-8">
                <label className={labelClass} htmlFor={`mp-${l.key}`}>Product {n + 1}</label>
                <select id={`mp-${l.key}`} className={inputClass} value={l.productId} onChange={(e) => update(l.key, { productId: e.target.value })}>
                  <option value="">Choose a product…</option>
                  {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.unit}){p.category ? ` · ${p.category}` : ''}</option>)}
                </select>
              </div>
              <div className="col-span-3">
                <label className={labelClass} htmlFor={`mq-${l.key}`}>Quantity</label>
                <input id={`mq-${l.key}`} type="number" min={0} step={byId.get(l.productId)?.allowsDecimals ? '0.001' : '1'} className={`${inputClass} font-mono`} value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} />
              </div>
              <div className="col-span-1 pb-2">
                {lines.length > 1 && <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label={`Remove product ${n + 1}`} className="p-1 text-[var(--text-muted)] hover:text-red-600"><Trash2 className="w-4 h-4" /></button>}
              </div>
            </div>
          ))}
          <button type="button" className={plainButton} onClick={() => setLines((ls) => [...ls, { key: `l${Date.now()}`, productId: '', quantity: '1' }])}><Plus className="w-4 h-4" /> Add another product</button>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={labelClass} htmlFor="mr-reason">Reason</label>
              <select id="mr-reason" className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)}>
                {reasons.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="mr-date">Date</label>
              <input id="mr-date" type="date" max={addisToday()} className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div>
              <label className={labelClass} htmlFor="mr-booking">Bride / booking {reasonRow?.requiresCustomer ? <span className="text-red-600">*</span> : '(optional)'}</label>
              {myBookings.length > 0 || bookingCode ? (
                <select id="mr-booking" className={inputClass} value={booking} onChange={(e) => setBooking(e.target.value)}>
                  <option value="">—</option>
                  {bookingCode && !myBookings.some((m) => m.id === booking) && <option value={bookingCode}>{bookingCode}</option>}
                  {myBookings.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              ) : (
                <p className="text-[11px] text-[var(--text-muted)] pt-2">No assigned bookings. Service usage for a bride is recorded by the stock manager.</p>
              )}
            </div>
          </div>
          <div>
            <label className={labelClass} htmlFor="mr-notes">Notes (optional)</label>
            <input id="mr-notes" className={inputClass} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Bridal makeup for Meron" />
          </div>
          <ErrorBox message={error} />
          <div className="flex justify-end gap-2">
            <button type="button" className={plainButton} onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className={goldButton} disabled={saving}><Send className="w-4 h-4" /> {saving ? 'Sending…' : 'Send report'}</button>
          </div>
        </form>
      )}

      {mine && mine.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-[var(--border)]">
          <h4 className="font-serif font-bold">My recent reports</h4>
          <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] max-h-56 overflow-y-auto">
            {mine.slice(0, 20).map((u) => (
              <li key={u.id} className="px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
                <span>{dateLabel(u.usageDate)} · <strong>{qty(u.quantity)} {u.product.unit}</strong> {u.product.name} · {u.reasonLabel}{u.booking ? ` · ${u.booking.code}` : ''}</span>
                <span className="flex items-center gap-1.5"><UsageStatusPill status={u.status} />{u.rejectionReason && <span className="text-[var(--text-muted)]">{u.rejectionReason}</span>}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Dialog>
  );
}
