import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, History, Search, Undo2 } from 'lucide-react';
import { notifyDataChanged } from '@/lib/api-client';
import { Movement, MOVEMENT_LABEL, MovementType, qty, StockMeta, stockApi } from '@/lib/stock';
import { birr, dateLabel } from '@/lib/employees';
import { cardClass, Dialog, ErrorBox, inputClass, labelClass, plainButton, Spinner } from '../employees/ui';
import { EmptyState } from '../portal/parts';
import { MovementPill, QtyChange } from './parts';

/**
 * Every stock movement, newest first, with the balance before and after, who was responsible and who
 * recorded it. Mistakes are undone with a reversal; nothing is edited or deleted.
 */
export default function HistoryTab({ meta, onToast, onOpenProduct }: { meta: StockMeta | null; onToast: (m: string) => void; onOpenProduct: (id: number) => void }) {
  const [filters, setFilters] = useState({ type: '', categoryId: '', employeeId: '', userId: '', from: '', to: '' });
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [rows, setRows] = useState<Movement[] | null>(null);
  const [info, setInfo] = useState<{ total: number; lastPage: number } | null>(null);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [reversing, setReversing] = useState<Movement | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let alive = true;
    stockApi.movements({ ...filters, search: query, page, perPage })
      .then((r) => { if (!alive) return; setRows(r.data); setInfo({ total: r.meta.total, lastPage: r.meta.lastPage }); setError(''); })
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load the history.'));
    return () => { alive = false; };
  }, [filters, query, page, perPage, reloadKey]);

  const set = (k: keyof typeof filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { setFilters((f) => ({ ...f, [k]: e.target.value })); setPage(1); };
  const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Addis_Ababa' }) : '');

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 items-end">
        <div className="col-span-2">
          <label className={labelClass} htmlFor="hi-search">Search</label>
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
            <input id="hi-search" className={`${inputClass} pl-9`} placeholder="Product, bride, employee, booking, reason" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
        <div>
          <label className={labelClass} htmlFor="hi-type">Type</label>
          <select id="hi-type" className={inputClass} value={filters.type} onChange={set('type')}>
            <option value="">All</option>
            {(Object.keys(MOVEMENT_LABEL) as MovementType[]).map((t) => <option key={t} value={t}>{MOVEMENT_LABEL[t]}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="hi-cat">Category</label>
          <select id="hi-cat" className={inputClass} value={filters.categoryId} onChange={set('categoryId')}>
            <option value="">All</option>
            {meta?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="hi-emp">Employee responsible</label>
          <select id="hi-emp" className={inputClass} value={filters.employeeId} onChange={set('employeeId')}>
            <option value="">All</option>
            {meta?.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="hi-user">Recorded by</label>
          <select id="hi-user" className={inputClass} value={filters.userId} onChange={set('userId')}>
            <option value="">Anyone</option>
            {meta?.recorders.map((u) => <option key={u.id} value={u.id}>{u.name} · {u.roleLabel}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="hi-from">From</label>
          <input id="hi-from" type="date" className={inputClass} value={filters.from} onChange={set('from')} />
        </div>
        <div>
          <label className={labelClass} htmlFor="hi-to">To</label>
          <input id="hi-to" type="date" className={inputClass} value={filters.to} onChange={set('to')} />
        </div>
      </div>

      <ErrorBox message={error} />
      <div className={`${cardClass} overflow-hidden`}>
        {!rows ? <Spinner /> : rows.length === 0 ? <EmptyState icon={History} title="No stock movements match" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="text-left py-2.5 px-3">Date & time</th>
                  <th className="text-left py-2.5 px-3">Product</th>
                  <th className="text-left py-2.5 px-3">Type</th>
                  <th className="text-right py-2.5 px-3">Change</th>
                  <th className="text-right py-2.5 px-3">Before</th>
                  <th className="text-right py-2.5 px-3">After</th>
                  <th className="text-left py-2.5 px-3">Employee responsible</th>
                  <th className="text-left py-2.5 px-3">Recorded by</th>
                  <th className="text-left py-2.5 px-3">Bride / customer</th>
                  <th className="text-left py-2.5 px-3">Description</th>
                  <th className="py-2.5 px-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {rows.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2.5 px-3 whitespace-nowrap">{dateLabel(m.movementDate)}<div className="text-[var(--text-muted)]">recorded {time(m.createdAt)}</div></td>
                    <td className="py-2.5 px-3"><button type="button" className="font-semibold hover:text-[var(--gold-text)] text-left" onClick={() => onOpenProduct(m.product.id)}>{m.product.name}</button><div className="text-[var(--text-muted)]">{m.category}</div></td>
                    <td className="py-2.5 px-3"><MovementPill type={m.type} />{m.reversed && <div className="text-[10px] text-[var(--text-muted)] mt-0.5">reversed</div>}</td>
                    <td className="py-2.5 px-3 text-right"><QtyChange value={m.quantityChange} /></td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{qty(m.quantityBefore)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">{qty(m.quantityAfter)} <span className="font-sans font-normal text-[var(--text-muted)]">{m.product.amountUnit}</span></td>
                    <td className="py-2.5 px-3">{m.employee ?? '—'}</td>
                    <td className="py-2.5 px-3">{m.user ?? '—'}</td>
                    <td className="py-2.5 px-3">{m.customer?.name ?? (m.booking ? m.booking.customerName : '—')}{m.booking && <div className="font-mono text-[var(--text-muted)]">{m.booking.code}</div>}</td>
                    <td className="py-2.5 px-3 text-[var(--text-muted)] max-w-64">{m.description}</td>
                    <td className="py-2.5 px-3 text-right">
                      {!m.reversed && !['initial', 'reversal'].includes(m.type) && (
                        <button type="button" className={plainButton} onClick={() => setReversing(m)} title="Undo with an opposite movement"><Undo2 className="w-3.5 h-3.5" /> Reverse</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {info && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[var(--text-muted)]">{info.total} movement{info.total === 1 ? '' : 's'}</span>
          <div className="flex items-center gap-2">
            <select className={`${inputClass} w-auto py-1`} value={perPage} onChange={(e) => { setPerPage(Number(e.target.value)); setPage(1); }} aria-label="Rows per page">
              {[25, 50, 100].map((n) => <option key={n} value={n}>{n} per page</option>)}
            </select>
            <button type="button" className={plainButton} disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page"><ChevronLeft className="w-4 h-4" /></button>
            <span>Page {page} of {info.lastPage}</span>
            <button type="button" className={plainButton} disabled={page >= info.lastPage} onClick={() => setPage((p) => p + 1)} aria-label="Next page"><ChevronRight className="w-4 h-4" /></button>
          </div>
        </div>
      )}

      {reversing && <ReverseDialog m={reversing} onClose={() => setReversing(null)} onDone={(r) => {
        setReversing(null);
        setPage(1);
        setReloadKey((k) => k + 1);
        notifyDataChanged();
        onToast(`Reversed: ${r.product.name} ${r.quantityChange > 0 ? '+' : ''}${qty(r.quantityChange)} → ${qty(r.quantityAfter)} in stock.`);
      }} />}
    </div>
  );
}

function ReverseDialog({ m, onClose, onDone }: { m: Movement; onClose: () => void; onDone: (r: Movement) => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) return setError('Give a reason.');
    setBusy(true);
    try {
      onDone(await stockApi.reverse(m.id, reason.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reverse.');
      setBusy(false);
    }
  };
  return (
    <Dialog title="Reverse this movement?" subtitle={`${MOVEMENT_LABEL[m.type]} of ${qty(Math.abs(m.quantityChange))} ${m.product.amountUnit ?? ''} ${m.product.name} on ${dateLabel(m.movementDate)}`} onClose={onClose} labelledBy="reverse-title">
      <form onSubmit={submit} className="space-y-3">
        <p className="text-xs">An opposite movement of <strong>{m.quantityChange > 0 ? '−' : '+'}{qty(Math.abs(m.quantityChange))}</strong> is added; the original stays in the history.
          {m.type === 'purchase' && m.unitCost ? ` The cost (${birr(Math.abs(m.quantityChange) * m.unitCost)}) is also taken back out of Finance expenses.` : ''}</p>
        <label className={labelClass} htmlFor="rv-reason">Reason</label>
        <input id="rv-reason" className={inputClass} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Entered twice by mistake" autoFocus />
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={plainButton} onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50" disabled={busy}>{busy ? 'Saving…' : 'Reverse'}</button>
        </div>
      </form>
    </Dialog>
  );
}
