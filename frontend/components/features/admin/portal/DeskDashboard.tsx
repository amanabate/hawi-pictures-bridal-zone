import React, { useEffect, useState } from 'react';
import { Bell, CalendarCheck, CalendarClock, Clock, CheckCircle2, PackageMinus, Users, Wallet } from 'lucide-react';
import ReportStockUsageDialog from './ReportStockUsageDialog';
import { DATA_CHANGED_EVENT } from '@/lib/api-client';
import { DeskBookingBrief, eventDateLabel, meApi, MyDashboard, PERIOD_SHORT, StudioNotification } from '@/lib/portal';
import { birr, dateLabel } from '@/lib/employees';
import { cardClass, ErrorBox, plainButton, Spinner } from '../employees/ui';
import { BookingStatusPill, EmptyState, NotificationItem, PageHeader, StatCard } from './parts';

type DeskTab = 'Customers' | 'Bookings' | 'Calendar' | 'Payments' | 'Notifications';

/** Receptionist dashboard: customers, today's and upcoming bookings, and the customer-payment picture. */
export default function DeskDashboard({ name, onNavigate, onOpenBooking, onOpenNotification, onToast }: {
  name: string;
  onNavigate: (tab: DeskTab) => void;
  onOpenBooking: (bookingId: string) => void;
  onOpenNotification: (n: StudioNotification) => void;
  onToast?: (message: string) => void;
}) {
  const [data, setData] = useState<MyDashboard | null>(null);
  const [reporting, setReporting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = () => meApi.dashboard().then(setData).catch((err) => setError(err instanceof Error ? err.message : 'Could not load the dashboard.'));
    void load();
    window.addEventListener(DATA_CHANGED_EVENT, load);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, load);
  }, []);

  if (error && !data) return <ErrorBox message={error} />;
  if (!data?.desk) return <Spinner />;
  const d = data.desk;

  const row = (b: DeskBookingBrief) => (
    <li key={b.id}>
      <button type="button" onClick={() => onOpenBooking(b.id)} className="w-full text-left p-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--gold)]/50 flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-[var(--text)]">{b.customerName} <span className="font-mono text-[11px] text-[var(--text-muted)]">{b.bookingCode}</span></span>
          <span className="block text-[11px] text-[var(--text-muted)]">
            {eventDateLabel(b.eventDate)} · {PERIOD_SHORT[b.period]} · {b.packageName}
            {b.team.length ? ` · ${b.team.join(', ')}` : ' · no team yet'}
          </span>
        </span>
        <BookingStatusPill status={b.status} />
      </button>
    </li>
  );

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <PageHeader
        title={`Welcome, ${name.split(' ')[0]}`}
        subtitle={new Date().toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        actions={data.employee ? <button type="button" className={plainButton} onClick={() => setReporting(true)}><PackageMinus className="w-4 h-4" /> Report products used</button> : undefined}
      />
      {reporting && <ReportStockUsageDialog job="receptionist" onClose={() => setReporting(false)} onSent={(m) => { setReporting(false); onToast?.(m); }} />}

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <StatCard label="Customers" value={d.totalCustomers} icon={Users} onClick={() => onNavigate('Customers')} />
        <StatCard label="Today" value={d.todaysBookings.length} icon={CalendarCheck} hint="bookings today" onClick={() => onNavigate('Calendar')} />
        <StatCard label="Upcoming" value={d.upcomingCount} icon={CalendarClock} tone="sky" onClick={() => onNavigate('Calendar')} />
        <StatCard label="Pending" value={d.pending} icon={Clock} tone="amber" onClick={() => onNavigate('Bookings')} />
        <StatCard label="Confirmed" value={d.confirmed} icon={CheckCircle2} tone="emerald" onClick={() => onNavigate('Bookings')} />
        <StatCard label="Unread" value={data.unreadNotifications} icon={Bell} tone="zinc" hint="notifications" onClick={() => onNavigate('Notifications')} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          <section className={`${cardClass} p-4 sm:p-5 space-y-3`}>
            <h2 className="font-serif font-bold text-lg text-[var(--text)]">Today’s bookings</h2>
            {d.todaysBookings.length === 0 ? <EmptyState icon={CalendarCheck} title="No appointments today" /> : <ul className="space-y-2">{d.todaysBookings.map(row)}</ul>}
          </section>
          <section className={`${cardClass} p-4 sm:p-5 space-y-3`}>
            <div className="flex items-center justify-between">
              <h2 className="font-serif font-bold text-lg text-[var(--text)]">Upcoming appointments (14 days)</h2>
              <button type="button" className={plainButton} onClick={() => onNavigate('Calendar')}>Calendar</button>
            </div>
            {d.upcoming.length === 0 ? <EmptyState icon={CalendarClock} title="Nothing in the next two weeks" /> : <ul className="space-y-2">{d.upcoming.map(row)}</ul>}
          </section>
        </div>

        <div className="space-y-5">
          <section className={`${cardClass} p-4 sm:p-5 space-y-3`}>
            <div className="flex items-center justify-between">
              <h2 className="font-serif font-bold text-lg text-[var(--text)]">Customer payments</h2>
              <Wallet className="w-4 h-4 text-[var(--gold)]" />
            </div>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-2"><dt className="text-[var(--text-muted)]">Deposits to verify</dt><dd className="font-semibold tabular-nums">{d.payments.awaitingVerificationCount} · {birr(d.payments.awaitingVerificationAmount)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-[var(--text-muted)]">Balances still due</dt><dd className="font-semibold tabular-nums">{d.payments.balancesDueCount} · {birr(d.payments.balancesDueAmount)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-[var(--text-muted)]">Payments verified today</dt><dd className="font-semibold tabular-nums">{d.payments.recordedToday}</dd></div>
            </dl>
            <button type="button" className={`${plainButton} w-full`} onClick={() => onNavigate('Payments')}>Open Payments</button>
          </section>

          <section className={`${cardClass} p-4 sm:p-5 space-y-3`}>
            <div className="flex items-center justify-between">
              <h2 className="font-serif font-bold text-lg text-[var(--text)]">Recent customers</h2>
              <button type="button" className={plainButton} onClick={() => onNavigate('Customers')}>All</button>
            </div>
            {d.recentCustomers.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No customers yet.</p>
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {d.recentCustomers.map((c) => (
                  <li key={c.id} className="py-2 text-xs flex justify-between gap-2">
                    <span><span className="font-semibold text-[var(--text)]">{c.fullName}</span><span className="block font-mono text-[var(--text-muted)]">{c.phone}</span></span>
                    <span className="text-right text-[var(--text-muted)]">{c.bookings} booking{c.bookings === 1 ? '' : 's'}<span className="block">{dateLabel(c.createdAt)}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={`${cardClass} p-4 sm:p-5 space-y-3`}>
            <div className="flex items-center justify-between">
              <h2 className="font-serif font-bold text-lg text-[var(--text)]">Notifications</h2>
              <button type="button" className={plainButton} onClick={() => onNavigate('Notifications')}>All</button>
            </div>
            {data.recentNotifications.length === 0 ? <p className="text-xs text-[var(--text-muted)]">Nothing new.</p> : (
              <div className="space-y-2">{data.recentNotifications.map((n) => <NotificationItem key={n.id} n={n} compact onOpen={onOpenNotification} />)}</div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
