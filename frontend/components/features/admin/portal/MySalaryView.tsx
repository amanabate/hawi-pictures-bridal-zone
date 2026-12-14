import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Wallet, Lock, FileDown } from 'lucide-react';
import { meApi, MySalary, NEW_NOTIFICATION_EVENT, StudioNotification } from '@/lib/portal';
import { birr, dateLabel, monthLabel, shiftMonth, TX_LABEL } from '@/lib/employees';
import { cardClass, ErrorBox, plainButton, SalaryStatusPill, Spinner } from '../employees/ui';
import { EmptyState, PageHeader, StatCard } from './parts';
import { exportTableToPDF } from '@/lib/pdf-export';

/** My Salary: read-only view of the signed-in employee's own salary records. */
export default function MySalaryView() {
  const [month, setMonth] = useState<string | undefined>(undefined);
  const [data, setData] = useState<MySalary | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  // Salary paid while this page is open: show the new figures at once.
  useEffect(() => {
    const onNew = (e: Event) => {
      if ((e as CustomEvent<StudioNotification>).detail?.kind?.startsWith('salary')) setReloadKey((k) => k + 1);
    };
    window.addEventListener(NEW_NOTIFICATION_EVENT, onNew);
    return () => window.removeEventListener(NEW_NOTIFICATION_EVENT, onNew);
  }, []);

  useEffect(() => {
    let alive = true;
    meApi
      .salary(month)
      .then((d) => {
        if (!alive) return;
        setData(d);
        setError('');
      })
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load your salary.'));
    return () => {
      alive = false;
    };
  }, [month, reloadKey]);

  if (error && data === undefined) return <ErrorBox message={error} />;
  if (data === undefined) return <Spinner />;
  if (data === null) {
    return (
      <div className="space-y-5">
        <PageHeader title="My Salary" />
        <div className={cardClass}>
          <EmptyState icon={Wallet} title="No salary record is linked to this login" hint="Salary records belong to employee profiles. Ask the studio owner to add you in My Employees." />
        </div>
      </div>
    );
  }

  const r = data.record;
  const earliest = data.history.length ? data.history[data.history.length - 1].month : data.currentMonth;
  const canPrev = data.month > earliest;
  const canNext = data.month < data.currentMonth;

  const exportPdf = () => {
    if (!data.transactions.length && !data.history.length) return;
    
    const txData = data.transactions.map(t => ({
      date: dateLabel(t.date),
      type: TX_LABEL[t.type],
      amount: birr(t.amount),
      method: t.method || '—',
      note: t.description || ''
    }));
    
    exportTableToPDF({
      title: 'My Salary Statement',
      subtitle: `${data.employee.fullName} · ${monthLabel(data.month)}`,
      columns: [
        { header: 'Date', key: 'date', width: 30 },
        { header: 'Type', key: 'type', width: 35 },
        { header: 'Amount', key: 'amount', width: 30 },
        { header: 'Method', key: 'method', width: 25 },
        { header: 'Note', key: 'note', width: 'auto' }
      ],
      data: txData,
      filename: `hawi_salary_${data.month}_${new Date().toISOString().slice(0, 10)}.pdf`,
      orientation: 'portrait',
      footerText: `Employee Portal · My Salary · ${data.employee.employeeCode}`
    });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="My Salary"
        subtitle={`${data.employee.fullName} · ${data.employee.employeeCode} · ${data.employee.roleLabel}`}
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={exportPdf}
              disabled={!data.transactions.length}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Save PDF</span>
            </button>
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
              <Lock className="w-3.5 h-3.5" /> Read-only
            </span>
          </div>
        }
      />

      <div className="flex items-center gap-2">
        <button type="button" className={plainButton} onClick={() => setMonth(shiftMonth(data.month, -1))} disabled={!canPrev} aria-label="Previous month">
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="font-serif text-lg font-bold text-[var(--text)] min-w-40 text-center">{monthLabel(data.month)}</span>
        <button type="button" className={plainButton} onClick={() => setMonth(shiftMonth(data.month, 1))} disabled={!canNext} aria-label="Next month">
          <ChevronRight className="w-4 h-4" />
        </button>
        {r && <SalaryStatusPill status={r.status} />}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Monthly salary" value={birr(r?.baseSalary ?? data.monthlySalary)} icon={Wallet} hint={r && r.adjustments ? `Adjustments ${birr(r.adjustments)} → ${birr(r.payable)}` : undefined} />
        <StatCard label="Received" value={birr(r?.paid ?? 0)} icon={Wallet} tone="emerald" hint={r && r.withdrawn ? `incl. ${birr(r.withdrawn)} advances / withdrawals` : undefined} />
        <StatCard label="Remaining" value={birr(r?.remaining ?? null)} icon={Wallet} tone="amber" />
        <StatCard label="Owed from all months" value={birr(data.totalOutstanding)} icon={Wallet} tone="zinc" />
      </div>

      <section className={`${cardClass} overflow-hidden`}>
        <h2 className="px-4 py-3 border-b border-[var(--border)] font-serif font-bold text-[var(--text)]">Payments, advances and withdrawals · {monthLabel(data.month)}</h2>
        {!r ? (
          <EmptyState icon={Wallet} title="No salary record for this month" />
        ) : data.transactions.length === 0 ? (
          <EmptyState icon={Wallet} title="Nothing paid yet this month" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="text-left py-2.5 px-4">Date</th>
                  <th className="text-left py-2.5 px-4">Type</th>
                  <th className="text-right py-2.5 px-4">Amount</th>
                  <th className="text-left py-2.5 px-4">Method</th>
                  <th className="text-left py-2.5 px-4">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {data.transactions.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2.5 px-4 whitespace-nowrap">{dateLabel(t.date)}</td>
                    <td className="py-2.5 px-4 font-semibold">{TX_LABEL[t.type]}</td>
                    <td className={`py-2.5 px-4 text-right font-mono tabular-nums ${t.type === 'adjustment' && t.amount < 0 ? 'text-red-600 dark:text-red-400' : ''}`}>{birr(t.amount)}</td>
                    <td className="py-2.5 px-4 capitalize">{t.method ?? '—'}</td>
                    <td className="py-2.5 px-4 text-[var(--text-muted)]">{t.description ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={`${cardClass} overflow-hidden`}>
        <h2 className="px-4 py-3 border-b border-[var(--border)] font-serif font-bold text-[var(--text)]">Salary history</h2>
        {data.history.length === 0 ? (
          <EmptyState icon={Wallet} title="No months on record yet" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="text-left py-2.5 px-4">Month</th>
                  <th className="text-right py-2.5 px-4">Salary</th>
                  <th className="text-right py-2.5 px-4">Received</th>
                  <th className="text-right py-2.5 px-4">Remaining</th>
                  <th className="text-left py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {data.history.map((h) => (
                  <tr key={h.month} className={h.month === data.month ? 'bg-[var(--gold)]/5' : ''}>
                    <td className="py-2.5 px-4">
                      <button type="button" className="font-semibold text-[var(--gold-text)] hover:underline" onClick={() => setMonth(h.month)}>{monthLabel(h.month)}</button>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{birr(h.payable)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{birr(h.paid)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{birr(h.remaining)}</td>
                    <td className="py-2.5 px-4"><SalaryStatusPill status={h.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <ErrorBox message={error} />
    </div>
  );
}
