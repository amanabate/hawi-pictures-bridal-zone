import React, { useEffect, useState } from 'react';
import { Bell, Calendar, CheckCircle2, CircleDashed, ClipboardList, Clock, MapPin, PackageMinus, Users, Wallet } from 'lucide-react';
import ReportStockUsageDialog from './ReportStockUsageDialog';
import { eventDateLabel, meApi, MyDashboard, PERIOD_SHORT, StudioNotification } from '@/lib/portal';
import { DATA_CHANGED_EVENT } from '@/lib/api-client';
import { birr, dateLabel, monthLabel } from '@/lib/employees';
import { cardClass, ErrorBox, plainButton, SalaryStatusPill, Spinner } from '../employees/ui';
import { AssignmentPill, EmptyState, NotificationItem, PageHeader, StatCard } from './parts';

/** Dashboard for camera men, makeup artists, cleaners and stock managers. Every figure is counted by the server. */
export default function EmployeeDashboard({ onNavigate, onOpenNotification, onToast, refreshKey = 0, children }: {
  onNavigate: (tab: 'work' | 'notifications' | 'salary', assignmentId?: number) => void;
  onOpenNotification: (n: StudioNotification) => void;
  onToast?: (message: string) => void;
  refreshKey?: number;
  /** Job-specific block under the greeting (the stock overview for stock managers). */
  children?: React.ReactNode;
}) {
  const [data, setData] = useState<MyDashboard | null>(null);
  const [error, setError] = useState('');
  const [reporting, setReporting] = useState(false);

  useEffect(() => {
    const load = () => meApi.dashboard().then(setData).catch((err) => setError(err instanceof Error ? err.message : 'Could not load your dashboard.'));
    void load();
    window.addEventListener(DATA_CHANGED_EVENT, load);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, load);
  }, [refreshKey]);

  if (error && !data) return <ErrorBox message={error} />;
  if (!data) return <Spinner />;

  const e = data.employee;
  const work = data.work;
  const isMakeup = e?.role === 'makeup_artist';
  const greeting = (() => {
    const h = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'Africa/Addis_Ababa' }));
    return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  })();

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <PageHeader
        title={`${greeting}${e ? `, ${e.fullName.split(' ')[0]}` : ''}`}
        subtitle={e ? `${e.roleLabel} · ${e.employeeCode}` : undefined}
        actions={e && e.role !== 'stock_manager' ? <button type="button" className={plainButton} onClick={() => setReporting(true)}><PackageMinus className="w-4 h-4" /> Report products used</button> : undefined}
      />
      {children}
      {reporting && <ReportStockUsageDialog job={e?.role ?? null} onClose={() => setReporting(false)} onSent={(m) => { setReporting(false); onToast?.(m); }} />}

      {work && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard label={isMakeup ? 'Assigned bookings' : 'Assigned customers'} value={isMakeup ? work.total : work.customers} icon={Users} onClick={() => onNavigate('work')} hint={`${work.total} assignment${work.total === 1 ? '' : 's'}`} />
          <StatCard label="Pending" value={work.pending} icon={Clock} tone="amber" onClick={() => onNavigate('work')} />
          <StatCard label="In progress" value={work.inProgress} icon={CircleDashed} tone="sky" onClick={() => onNavigate('work')} />
          <StatCard label="Completed" value={work.completed} icon={CheckCircle2} tone="emerald" onClick={() => onNavigate('work')} />
        </div>
      )}

      {!work && e && (
        <section className={`${cardClass} p-5 grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs`}>
          {[
            ['Name', e.fullName],
            ['Job', e.roleLabel],
            ['Employee ID', e.employeeCode],
            ['Working since', dateLabel(e.startDate)],
            ['Phone', e.phone]
          ].map(([label, value]) => (
            <div key={label}>
              <div className="text-[10px] uppercase tracking-wider font-semibold text-[var(--text-muted)]">{label}</div>
              <div className="text-sm font-semibold text-[var(--text)] mt-0.5 break-all">{value}</div>
            </div>
          ))}
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          {work && (
            <section className={`${cardClass} p-4 sm:p-5 space-y-3`}>
              <div className="flex items-center justify-between">
                <h2 className="font-serif font-bold text-lg text-[var(--text)]">{isMakeup ? 'Upcoming appointments' : 'Upcoming photography appointments'}</h2>
                <button type="button" className={plainButton} onClick={() => onNavigate('work')}>See all</button>
              </div>
              {work.upcoming.length === 0 ? (
                <EmptyState icon={Calendar} title="No upcoming appointments" />
              ) : (
                <ul className="space-y-2">
                  {work.upcoming.map((a) => (
                    <li key={a.id}>
                      <button type="button" onClick={() => onNavigate('work', a.id)} className="w-full text-left flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--gold)]/50">
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-[var(--text)]">{a.booking.customerName}</span>
                          <span className="block text-[11px] text-[var(--text-muted)]">
                            <Calendar className="inline w-3 h-3 mr-1" />{eventDateLabel(a.booking.eventDate)} · {PERIOD_SHORT[a.booking.period]}
                            {a.booking.venue ? <><MapPin className="inline w-3 h-3 mx-1" />{a.booking.venue}</> : null}
                          </span>
                        </span>
                        <AssignmentPill status={a.status} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {work.cancelled > 0 && <p className="text-[11px] text-[var(--text-muted)]">{work.cancelled} assignment{work.cancelled === 1 ? ' was' : 's were'} on cancelled or expired bookings.</p>}
            </section>
          )}

          {data.instructions !== undefined && (
            <section className={`${cardClass} p-4 sm:p-5 space-y-3`}>
              <h2 className="font-serif font-bold text-lg text-[var(--text)]">Cleaning tasks and instructions</h2>
              {data.instructions.length === 0 ? (
                <EmptyState icon={ClipboardList} title="No tasks right now" hint="Work instructions and schedule reminders from the studio owner appear here." />
              ) : (
                <div className="space-y-2">{data.instructions.map((n) => <NotificationItem key={n.id} n={n} compact onOpen={onOpenNotification} />)}</div>
              )}
            </section>
          )}

          <section className={`${cardClass} p-4 sm:p-5 space-y-3`}>
            <div className="flex items-center justify-between">
              <h2 className="font-serif font-bold text-lg text-[var(--text)]">Recent notifications</h2>
              <button type="button" className={plainButton} onClick={() => onNavigate('notifications')}>
                <Bell className="w-3.5 h-3.5" /> {data.unreadNotifications} unread
              </button>
            </div>
            {data.recentNotifications.length === 0 ? (
              <EmptyState icon={Bell} title="No notifications yet" />
            ) : (
              <div className="space-y-2">{data.recentNotifications.map((n) => <NotificationItem key={n.id} n={n} compact onOpen={onOpenNotification} />)}</div>
            )}
          </section>
        </div>

        <section className={`${cardClass} p-4 sm:p-5 space-y-3 h-fit`}>
          <div className="flex items-center justify-between">
            <h2 className="font-serif font-bold text-lg text-[var(--text)]">Salary · {data.salary ? monthLabel(data.salary.month) : ''}</h2>
            <Wallet className="w-4 h-4 text-[var(--gold)]" />
          </div>
          {data.salary ? (
            <>
              <dl className="space-y-2 text-sm">
                {[
                  ['Monthly salary', birr(data.salary.payable ?? data.salary.baseSalary)],
                  ['Received', birr(data.salary.paid)],
                  ['Remaining', birr(data.salary.remaining)]
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-2">
                    <dt className="text-[var(--text-muted)]">{k}</dt>
                    <dd className="font-mono font-semibold tabular-nums text-[var(--text)]">{v}</dd>
                  </div>
                ))}
              </dl>
              <SalaryStatusPill status={data.salary.status} />
              <button type="button" className={`${plainButton} w-full`} onClick={() => onNavigate('salary')}>Open My Salary</button>
            </>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">No salary record is linked to this login.</p>
          )}
        </section>
      </div>
    </div>
  );
}
