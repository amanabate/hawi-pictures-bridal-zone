import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search, Users, Wallet, Banknote, Hourglass, CheckCircle2, CircleDashed, CircleAlert, History } from 'lucide-react';
import { birr, employeesApi, monthLabel, SalaryMonthOverview, SalaryRow, shiftMonth } from '@/lib/employees';
import { useServerDate } from '@/hooks/use-server-date';
import { cardClass, Dialog, ErrorBox, inputClass, plainButton, SalaryStatusPill, Spinner } from './ui';
import SalaryMonthDetail from './SalaryMonthDetail';

/** My Employees → Salary Management: one month at a time, opened (and initialized once) on the server. */
export default function SalaryManagement({ onNotice }: { onNotice: (m: string) => void }) {
  const { today } = useServerDate();
  const [month, setMonth] = useState('');
  const [data, setData] = useState<SalaryMonthOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [open, setOpen] = useState<SalaryRow | null>(null);
  const current = month || (today ? today.slice(0, 7) : '');

  const fetchMonth = useCallback(() => {
    if (!current) return Promise.resolve();
    return employeesApi
      .monthOverview(current)
      .then((d) => {
        setData(d);
        setError('');
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Could not load salaries.'))
      .finally(() => setLoading(false));
  }, [current]);
  useEffect(() => {
    void fetchMonth();
  }, [fetchMonth]);

  const go = (m: string) => {
    setLoading(true);
    setMonth(m);
  };
  const canGoNext = data ? current < data.latestOpenableMonth : false;

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.rows ?? []).filter(
      (r) => (!q || r.fullName.toLowerCase().includes(q) || r.employeeCode.toLowerCase().includes(q)) && (!statusFilter || r.status === statusFilter)
    );
  }, [data, search, statusFilter]);

  const s = data?.summary;
  const cards: Array<[string, string, React.ElementType]> = s
    ? [
        ['Total employees', String(s.totalEmployees), Users],
        ['Total expected salary', birr(s.totalExpected), Wallet],
        ['Total salary paid', birr(s.totalPaid), Banknote],
        ['Total remaining', birr(s.totalRemaining), Hourglass],
        ['Fully paid', String(s.fullyPaid), CheckCircle2],
        ['Partially paid', String(s.partiallyPaid), CircleDashed],
        ['Unpaid', String(s.unpaid), CircleAlert],
        ['Earlier months still owed', birr(s.earlierOutstanding), History]
      ]
    : [];

  return (
    <div className="space-y-4">
      {/* month selector */}
      <div className={`${cardClass} p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3`}>
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Previous month" onClick={() => go(shiftMonth(current, -1))} className={plainButton}><ChevronLeft className="w-4 h-4" /></button>
          <div className="min-w-[9rem] text-center font-serif text-lg font-bold" aria-live="polite">{current ? monthLabel(current) : '…'}</div>
          <button type="button" aria-label="Next month" disabled={!canGoNext} onClick={() => go(shiftMonth(current, 1))} className={plainButton}><ChevronRight className="w-4 h-4" /></button>
        </div>
        <label className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
          Jump to
          <input
            type="month"
            aria-label="Salary month"
            className={`${inputClass} w-40 [color-scheme:light] dark:[color-scheme:dark]`}
            value={current}
            max={data?.latestOpenableMonth}
            onChange={(e) => e.target.value && go(e.target.value)}
          />
        </label>
      </div>

      <ErrorBox message={error} />

      {/* summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {s
          ? cards.map(([label, value, Icon]) => (
              <div key={label} className={`${cardClass} p-4 min-w-0`}>
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <Icon className="w-3.5 h-3.5" /> {label}
                </div>
                <div className="mt-1.5 text-lg sm:text-xl font-bold tabular-nums truncate" title={value}>{value}</div>
              </div>
            ))
          : Array.from({ length: 8 }, (_, i) => <div key={i} className="h-20 rounded-2xl bg-[var(--card-subtle)] animate-pulse" />)}
      </div>

      {/* table */}
      <div className={`${cardClass} overflow-hidden`} aria-busy={loading}>
        <div className="p-3 sm:p-4 flex flex-col sm:flex-row gap-2 border-b border-[var(--border)]">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input type="search" aria-label="Search employees" className={`${inputClass} pl-9`} placeholder="Search by name or employee ID…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <select aria-label="Payment status" className={`${inputClass} sm:w-48`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All payment statuses</option>
            <option value="unpaid">Unpaid</option>
            <option value="partially_paid">Partially paid</option>
            <option value="fully_paid">Fully paid</option>
          </select>
        </div>

        {loading && !data ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <p className="p-10 text-center text-sm text-[var(--text-muted)]">
            {data?.rows.length ? 'No employees match your search or filter.' : `No employees were working in ${monthLabel(current)}. Create or invite employees in All Employees.`}
          </p>
        ) : (
          <div className={`overflow-x-auto transition-opacity ${loading ? 'opacity-50' : ''}`}>
            <table className="w-full text-xs">
              <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] text-[10px] uppercase tracking-wider">
                <tr>
                  <th className="text-left font-semibold px-4 py-3">Employee</th>
                  <th className="text-left font-semibold px-3 py-3">Role</th>
                  <th className="text-right font-semibold px-3 py-3">Monthly salary</th>
                  <th className="text-right font-semibold px-3 py-3">Total paid</th>
                  <th className="text-right font-semibold px-3 py-3">Remaining</th>
                  <th className="text-left font-semibold px-3 py-3">Status</th>
                  <th className="px-4 py-3"><span className="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.salaryMonthId}
                    tabIndex={0}
                    onClick={() => setOpen(r)}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setOpen(r))}
                    className="border-t border-[var(--border)] cursor-pointer hover:bg-[var(--card-subtle)] focus:outline-none focus:bg-[var(--card-subtle)]"
                  >
                    <td className="px-4 py-3">
                      <div className="font-semibold">{r.fullName}</div>
                      <div className="text-[var(--text-muted)] font-mono">{r.employeeCode}</div>
                      {r.earlierOutstanding > 0 && <div className="text-[10px] text-amber-700 dark:text-amber-400">+{birr(r.earlierOutstanding)} owed from earlier months</div>}
                    </td>
                    <td className="px-3 py-3">{r.roleLabel}</td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {birr(r.payable)}
                      {r.adjustments !== 0 && <div className="text-[10px] text-[var(--text-muted)]">base {birr(r.baseSalary)}</div>}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{birr(r.paid)}</td>
                    <td className="px-3 py-3 text-right tabular-nums font-bold">{birr(r.remaining)}</td>
                    <td className="px-3 py-3"><SalaryStatusPill status={r.status} /></td>
                    <td className="px-4 py-3 text-right"><span className="text-[11px] font-semibold text-[var(--gold-text)] whitespace-nowrap">Open →</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && rows.length > 0 && (
          <div className="px-4 py-3 border-t border-[var(--border)] text-xs text-[var(--text-muted)]">
            Showing <span className="font-semibold text-[var(--text)]">{rows.length}</span> of {data.rows.length} employees in {monthLabel(current)}
          </div>
        )}
      </div>

      {open && (
        <Dialog title="Salary details" subtitle={`${open.fullName} · ${open.roleLabel}`} onClose={() => setOpen(null)} wide labelledBy="salary-detail-title">
          <SalaryMonthDetail
            employeeId={open.employeeId}
            initialMonth={current}
            onNotice={onNotice}
            onChanged={() => void fetchMonth()}
          />
        </Dialog>
      )}
    </div>
  );
}
