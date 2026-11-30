import React, { useEffect, useState } from 'react';
import { History, Search, Undo2 } from 'lucide-react';
import { notifyDataChanged } from '@/lib/api-client';
import { Movement, MOVEMENT_LABEL, MovementType, qty, StockMeta, stockApi } from '@/lib/stock';
import { birr, dateLabel } from '@/lib/employees';
import { cardClass, Dialog, ErrorBox, inputClass, labelClass, plainButton, Spinner } from '../employees/ui';
import { EmptyState } from '../portal/parts';
import { MovementPill, QtyChange } from './parts';

/** Every stock movement, newest first. Mistakes are undone with a reversal; nothing is edited or deleted. */
export default function HistoryTab({ meta, onToast, onOpenProduct }: { meta: StockMeta | null; onToast: (m: string) => void; onOpenProduct: (id: number) => void }) {
  const [type, setType] = useState<MovementType | ''>('');
  const [employeeId, setEmployeeId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Movement[] | null>(null);
  const [info, setInfo] = useState<{ total: number; hasMore: boolean } | null>(null);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [reversing, setReversing] = useState<Movement | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let alive = true;
    stockApi.movements({ type, employeeId, from, to, search: query, page })
      .then((r) => { if (!alive) return; setRows((prev) => (page === 1 ? r.data : [...(prev ?? []), ...r.data])); setInfo(r.meta); setError(''); })
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load the history.'));
    return () => { alive = false; };
  }, [type, employeeId, from, to, query, page, reloadKey]);

  const filter = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-48 max-w-xs">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
          <input className={`${inputClass} pl-9`} placeholder="Product, code or description" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search history" />
        </div>
        <select className={`${inputClass} w-auto`} value={type} onChange={(e) => filter(setType)(e.target.value as MovementType | '')} aria-label="Movement type">
          <option value="">All movements</option>
          {(Object.keys(MOVEMENT_LABEL) as MovementType[]).map((t) => <option key={t} value={t}>{MOVEMENT_LABEL[t]}</option>)}
        </select>
        <select className={`${inputClass} w-auto`} value={employeeId} onChange={(e) => filter(setEmployeeId)(e.target.value)} aria-label="Employee">
          <option value="">All employees</option>
          {meta?.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
        <input type="date" className={`${inputClass} w-auto`} value={from} onChange={(e) => filter(setFrom)(e.target.value)} aria-label="From" />
        <input type="date" className={`${inputClass} w-auto`} value={to} onChange={(e) => filter(setTo)(e.target.value)} aria-label="To" />
      </div>
      {info && <p className="text-xs text-[var(--text-muted)]">{info.total} movement{info.total === 1 ? '' : 's'}</p>}
      <ErrorBox message={error} />
      <div className={`${cardClass} overflow-hidden`}>
        {!rows ? <Spinner /> : rows.length === 0 ? <EmptyState icon={History} title="No stock movements" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                <tr><th className="text-left py-2.5 px-4">Date & time</th><th className="text-left py-2.5 px-4">Product</th><th className="text-left py-2.5 px-4">Type</th><th className="text-right py-2.5 px-4">Before</th><th className="text-right py-2.5 px-4">Change</th><th className="text-right py-2.5 px-4">After</th><th className="text-left py-2.5 px-4">Responsible</th><th className="text-left py-2.5 px-4">Description</th><th className="py-2.5 px-4" /></tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {rows.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2.5 px-4 whitespace-nowrap">{dateLabel(m.createdAt, true)}</td>
                    <td className="py-2.5 px-4"><button type="button" className="font-semibold hover:text-[var(--gold-text)] text-left" onClick={() => onOpenProduct(m.product.id)}>{m.product.name}</button><div className="font-mono text-[var(--text-muted)]">{m.product.sku}</div></td>
                    <td className="py-2.5 px-4"><MovementPill type={m.type} />{m.reversed && <div className="text-[10px] text-[var(--text-muted)] mt-0.5">reversed</div>}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{qty(m.quantityBefore)}</td>
                    <td className="py-2.5 px-4 text-right"><QtyChange value={m.quantityChange} /></td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{qty(m.quantityAfter)} <span className="font-sans text-[var(--text-muted)]">{m.product.unit}</span></td>
                    <td className="py-2.5 px-4">{m.user}{m.employee && <div className="text-[var(--text-muted)]">employee: {m.employee}</div>}</td>
                    <td className="py-2.5 px-4 text-[var(--text-muted)] max-w-72">{m.description}</td>
                    <td className="py-2.5 px-4 text-right">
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
        {info?.hasMore && <div className="p-3 text-center border-t border-[var(--border)]"><button type="button" className={plainButton} onClick={() => setPage((p) => p + 1)}>Load more</button></div>}
      </div>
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
    <Dialog title="Reverse this movement?" subtitle={`${MOVEMENT_LABEL[m.type]} of ${qty(Math.abs(m.quantityChange))} ${m.product.unit ?? ''} ${m.product.name} on ${dateLabel(m.createdAt, true)}`} onClose={onClose} labelledBy="reverse-title">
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
