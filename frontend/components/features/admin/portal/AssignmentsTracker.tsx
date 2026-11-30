import React, { useEffect, useState } from 'react';
import { CheckCircle2, CircleDashed, ClipboardList, Clock, Search, UserX } from 'lucide-react';
import { assignmentsApi, AssignmentStatus, AssignmentTracking, eventDateLabel, PERIOD_SHORT } from '@/lib/portal';
import { DATA_CHANGED_EVENT } from '@/lib/api-client';
import { dateLabel } from '@/lib/employees';
import { cardClass, ErrorBox, inputClass, plainButton, Spinner } from '../employees/ui';
import { AssignmentPill, BookingStatusPill, EmptyState, PageHeader, StatCard } from './parts';

/**
 * Admin: who is assigned to what, pending / in progress / completed work, completion dates,
 * and each employee's work history (click an employee).
 */
export default function AssignmentsTracker({ onOpenBooking }: { onOpenBooking: (bookingId: string) => void }) {
  const [status, setStatus] = useState<AssignmentStatus | ''>('');
  const [employeeId, setEmployeeId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AssignmentTracking | null>(null);
  const [rows, setRows] = useState<AssignmentTracking['data']>([]);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const t = window.setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const onChange = () => { setPage(1); setReloadKey((k) => k + 1); };
    window.addEventListener(DATA_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, onChange);
  }, []);

  useEffect(() => {
    let alive = true;
    const params = new URLSearchParams({ page: String(page) });
    if (status) params.set('status', status);
    if (employeeId) params.set('employeeId', String(employeeId));
    if (query) params.set('search', query);
    assignmentsApi
      .list(params)
      .then((res) => {
        if (!alive) return;
        setData(res);
        setRows((prev) => (page === 1 ? res.data : [...prev, ...res.data]));
        setError('');
      })
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load assignments.'));
    return () => { alive = false; };
  }, [status, employeeId, query, page, reloadKey]);

  const pick = (s: AssignmentStatus | '') => { setStatus(s); setPage(1); };
  const person = data?.employees.find((e) => e.employeeId === employeeId);

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <PageHeader title="Assignments" subtitle="Camera men and makeup artists: assigned work, progress and completion" />
      <ErrorBox message={error} />
      {!data ? (
        <Spinner />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard label="Pending" value={data.summary.pending} icon={Clock} tone="amber" onClick={() => pick('pending')} />
            <StatCard label="In progress" value={data.summary.inProgress} icon={CircleDashed} tone="sky" onClick={() => pick('in_progress')} />
            <StatCard label="Completed" value={data.summary.completed} icon={CheckCircle2} tone="emerald" hint={`${data.summary.completedThisMonth} this month`} onClick={() => pick('completed')} />
            <StatCard label="Upcoming without team" value={data.summary.unassignedUpcoming} icon={UserX} tone="zinc" hint="Assign from the booking details" />
          </div>

          <section className={`${cardClass} overflow-hidden`}>
            <h2 className="px-4 py-3 border-b border-[var(--border)] font-serif font-bold text-[var(--text)]">Employees</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="text-left py-2.5 px-4">Employee</th>
                    <th className="text-right py-2.5 px-4">Pending</th>
                    <th className="text-right py-2.5 px-4">In progress</th>
                    <th className="text-right py-2.5 px-4">Completed</th>
                    <th className="text-left py-2.5 px-4">Last completed</th>
                    <th className="py-2.5 px-4" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {data.employees.map((e) => (
                    <tr key={e.employeeId} className={employeeId === e.employeeId ? 'bg-[var(--gold)]/5' : ''}>
                      <td className="py-2.5 px-4"><span className="font-semibold text-[var(--text)]">{e.fullName}</span> <span className="text-[var(--text-muted)]">· {e.roleLabel}{e.status !== 'active' ? ` · ${e.status}` : ''}</span></td>
                      <td className="py-2.5 px-4 text-right tabular-nums">{e.pending}</td>
                      <td className="py-2.5 px-4 text-right tabular-nums">{e.inProgress}</td>
                      <td className="py-2.5 px-4 text-right tabular-nums">{e.completed}</td>
                      <td className="py-2.5 px-4">{e.lastCompletedAt ? dateLabel(e.lastCompletedAt, true) : '—'}</td>
                      <td className="py-2.5 px-4 text-right">
                        <button type="button" className={plainButton} onClick={() => { setEmployeeId(employeeId === e.employeeId ? null : e.employeeId); setPage(1); }}>
                          {employeeId === e.employeeId ? 'Show everyone' : 'Work history'}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {data.employees.length === 0 && (
                    <tr><td colSpan={6} className="py-6 text-center text-[var(--text-muted)]">No camera men or makeup artists yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-1 p-1 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)]" role="tablist" aria-label="Filter by progress">
              {([['', 'All'], ['pending', 'Pending'], ['in_progress', 'In progress'], ['completed', 'Completed']] as Array<[AssignmentStatus | '', string]>).map(([id, label]) => (
                <button key={id || 'all'} type="button" role="tab" aria-selected={status === id} onClick={() => pick(id)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${status === id ? 'bg-[var(--gold)] text-black' : 'text-[var(--text-muted)] hover:text-[var(--text)]'}`}>{label}</button>
              ))}
            </div>
            <div className="relative flex-1 min-w-48 max-w-sm">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
              <input className={`${inputClass} pl-9`} placeholder="Customer, booking code or employee" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search assignments" />
            </div>
            {person && <span className="text-xs text-[var(--text-muted)]">Work history of <strong className="text-[var(--text)]">{person.fullName}</strong></span>}
          </div>

          <section className={`${cardClass} overflow-hidden`}>
            {rows.length === 0 ? (
              <EmptyState icon={ClipboardList} title="No assignments match" hint="Assign camera men and makeup artists from a booking's details or when registering a booking." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                    <tr>
                      <th className="text-left py-2.5 px-4">Booking</th>
                      <th className="text-left py-2.5 px-4">Event</th>
                      <th className="text-left py-2.5 px-4">Employee</th>
                      <th className="text-left py-2.5 px-4">Progress</th>
                      <th className="text-left py-2.5 px-4">Completed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {rows.map((a) => (
                      <tr key={a.id} className="hover:bg-[var(--card-subtle)] cursor-pointer" onClick={() => onOpenBooking(a.booking.id)}>
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-[var(--text)]">{a.booking.customerName}</div>
                          <div className="font-mono text-[var(--text-muted)]">{a.booking.bookingCode}</div>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {eventDateLabel(a.booking.eventDate)} · {PERIOD_SHORT[a.booking.period]}
                          {a.booking.status !== 'confirmed' && <div className="mt-1"><BookingStatusPill status={a.booking.status} /></div>}
                        </td>
                        <td className="py-2.5 px-4">{a.employeeName}<div className="text-[var(--text-muted)]">{a.roleLabel}</div></td>
                        <td className="py-2.5 px-4"><AssignmentPill status={a.status} /></td>
                        <td className="py-2.5 px-4">
                          {a.completedAt ? <>{dateLabel(a.completedAt, true)}<div className="text-[var(--text-muted)]">by {a.completedBy}</div></> : '—'}
                          {a.completionNote && <div className="text-[var(--text-muted)] italic max-w-64 truncate" title={a.completionNote}>“{a.completionNote}”</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {data.meta.hasMore && (
              <div className="p-3 text-center border-t border-[var(--border)]">
                <button type="button" className={plainButton} onClick={() => setPage((p) => p + 1)}>Load more</button>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
