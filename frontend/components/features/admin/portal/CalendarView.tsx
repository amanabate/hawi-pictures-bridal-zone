import React, { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Users } from 'lucide-react';
import type { Booking } from '@/lib/storage';
import { PERIOD_SHORT } from '@/lib/portal';
import { cardClass, plainButton } from '../employees/ui';
import { EmptyState, PageHeader } from './parts';
import ScheduleSettings from '../ScheduleSettings';
import { useAdminAuth } from '@/lib/admin-auth-context';

type Mode = 'day' | 'week' | 'month';

/** Status colours always come with the status written out (never colour alone). */
const STATUS_STYLE: Record<Booking['status'], { dot: string; chip: string }> = {
  Pending: { dot: 'bg-amber-500', chip: 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200' },
  Confirmed: { dot: 'bg-emerald-500', chip: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200' },
  Completed: { dot: 'bg-sky-500', chip: 'border-sky-500/40 bg-sky-500/10 text-sky-900 dark:text-sky-200' },
  Cancelled: { dot: 'bg-red-500', chip: 'border-red-500/30 bg-red-500/5 text-red-800 dark:text-red-300 line-through' },
  Rejected: { dot: 'bg-red-500', chip: 'border-red-500/30 bg-red-500/5 text-red-800 dark:text-red-300 line-through' },
  Expired: { dot: 'bg-zinc-400', chip: 'border-zinc-400/40 bg-zinc-500/5 text-zinc-600 dark:text-zinc-400 line-through' }
};
const PERIOD_ORDER: Record<string, number> = { morning: 0, full_day: 1, afternoon: 2, evening: 3 };

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const startOfWeek = (d: Date) => addDays(d, -((d.getDay() + 6) % 7)); // Monday

type CalendarTab = 'events' | 'booking-days';

/** Calendar of bookings: daily, weekly and monthly, with status indicators. Opens a booking on click. */
export default function CalendarView({ bookings, onOpenBooking }: { bookings: Booking[]; onOpenBooking: (b: Booking) => void }) {
  const { user } = useAdminAuth();
  const [calendarTab, setCalendarTab] = useState<CalendarTab>('events');
  const [mode, setMode] = useState<Mode>('month');
  const [cursor, setCursor] = useState(() => new Date());
  const [showClosed, setShowClosed] = useState(false);
  const today = ymd(new Date());

  const byDate = useMemo(() => {
    const map = new Map<string, Booking[]>();
    for (const b of bookings) {
      if (!showClosed && ['Cancelled', 'Rejected', 'Expired'].includes(b.status)) continue;
      const list = map.get(b.eventDate) ?? [];
      list.push(b);
      map.set(b.eventDate, list);
    }
    map.forEach((list) => list.sort((a, b) => (PERIOD_ORDER[a.period ?? 'full_day'] ?? 9) - (PERIOD_ORDER[b.period ?? 'full_day'] ?? 9)));
    return map;
  }, [bookings, showClosed]);

  const upcoming = useMemo(
    () => bookings.filter((b) => b.eventDate >= today && (b.status === 'Pending' || b.status === 'Confirmed')).sort((a, b) => a.eventDate.localeCompare(b.eventDate)).slice(0, 8),
    [bookings, today]
  );

  const move = (dir: -1 | 1) =>
    setCursor((c) => (mode === 'day' ? addDays(c, dir) : mode === 'week' ? addDays(c, dir * 7) : new Date(c.getFullYear(), c.getMonth() + dir, 1)));

  const heading =
    mode === 'day'
      ? cursor.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      : mode === 'week'
        ? `${startOfWeek(cursor).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })} – ${addDays(startOfWeek(cursor), 6).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })}`
        : cursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const chip = (b: Booking, compact: boolean) => (
    <button
      key={b.id}
      type="button"
      onClick={() => onOpenBooking(b)}
      title={`${b.fullName} · ${b.packageName} · ${b.status}`}
      className={`w-full text-left rounded-lg border px-1.5 py-1 ${STATUS_STYLE[b.status].chip} hover:brightness-95`}
    >
      <span className="flex items-center gap-1 text-[10px] sm:text-[11px] font-semibold truncate">
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_STYLE[b.status].dot}`} aria-hidden="true" />
        <span className="truncate">{b.fullName}</span>
      </span>
      {!compact && (
        <span className="block text-[10px] opacity-80 truncate">
          {PERIOD_SHORT[b.period ?? 'full_day']} · {b.status}
          {b.assignments?.length ? ` · ${b.assignments.map((a) => a.employeeName).join(', ')}` : ''}
        </span>
      )}
    </button>
  );

  const dayCell = (d: Date, inMonth = true) => {
    const key = ymd(d);
    const list = byDate.get(key) ?? [];
    return (
      <div key={key} className={`min-h-24 sm:min-h-28 p-1.5 border-b border-r border-[var(--border)] ${inMonth ? '' : 'opacity-40'} ${key === today ? 'bg-[var(--gold)]/5' : ''}`}>
        <button
          type="button"
          onClick={() => { setCursor(d); setMode('day'); }}
          className={`text-[11px] font-bold mb-1 w-6 h-6 rounded-full ${key === today ? 'bg-[var(--gold)] text-black' : 'text-[var(--text-muted)] hover:text-[var(--text)]'}`}
          aria-label={`Open ${d.toDateString()}`}
        >
          {d.getDate()}
        </button>
        <div className="space-y-1">
          {list.slice(0, 3).map((b) => chip(b, true))}
          {list.length > 3 && (
            <button type="button" className="text-[10px] font-semibold text-[var(--gold-text)]" onClick={() => { setCursor(d); setMode('day'); }}>+{list.length - 3} more</button>
          )}
        </div>
      </div>
    );
  };

  const monthGrid = () => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const start = startOfWeek(first);
    const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
    const weeks = days[35].getMonth() === cursor.getMonth() ? days : days.slice(0, 35);
    return (
      <div className="grid grid-cols-7 border-l border-t border-[var(--border)] rounded-xl overflow-hidden">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => (
          <div key={w} className="px-2 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] bg-[var(--card-subtle)] border-b border-r border-[var(--border)]">{w}</div>
        ))}
        {weeks.map((d) => dayCell(d, d.getMonth() === cursor.getMonth()))}
      </div>
    );
  };

  const weekGrid = () => {
    const start = startOfWeek(cursor);
    return (
      <div className="grid grid-cols-1 sm:grid-cols-7 gap-2">
        {Array.from({ length: 7 }, (_, i) => addDays(start, i)).map((d) => {
          const key = ymd(d);
          const list = byDate.get(key) ?? [];
          return (
            <div key={key} className={`rounded-xl border border-[var(--border)] p-2 min-h-32 ${key === today ? 'bg-[var(--gold)]/5 border-[var(--gold)]/40' : 'bg-[var(--surface)]'}`}>
              <button type="button" onClick={() => { setCursor(d); setMode('day'); }} className="text-[11px] font-bold text-[var(--text)] mb-2">
                {d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' })}
              </button>
              <div className="space-y-1.5">{list.length ? list.map((b) => chip(b, false)) : <p className="text-[10px] text-[var(--text-muted)]">Free</p>}</div>
            </div>
          );
        })}
      </div>
    );
  };

  const dayList = () => {
    const list = byDate.get(ymd(cursor)) ?? [];
    if (!list.length) return <EmptyState icon={CalendarDays} title="No bookings on this day" />;
    return (
      <ul className="space-y-2">
        {list.map((b) => (
          <li key={b.id}>
            <button type="button" onClick={() => onOpenBooking(b)} className="w-full text-left p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--gold)]/50 flex flex-wrap items-center gap-3 justify-between">
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-[var(--text)]">{b.fullName} <span className="font-mono text-[11px] text-[var(--text-muted)]">{b.bookingCode}</span></span>
                <span className="block text-xs text-[var(--text-muted)]">{b.timeOfDay} · {b.packageName}{b.venue ? ` · ${b.venue}` : ''}</span>
                <span className="block text-[11px] text-[var(--text-muted)] mt-0.5"><Users className="inline w-3 h-3 mr-1" />{b.assignments?.length ? b.assignments.map((a) => `${a.employeeName} (${a.roleLabel})`).join(', ') : 'No team assigned'}</span>
              </span>
              <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${STATUS_STYLE[b.status].chip}`}>{b.status}</span>
            </button>
          </li>
        ))}
      </ul>
    );
  };

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Top Tab Navigation */}
      <div className="border-b border-[var(--border)]">
        <div className="flex gap-1" role="tablist" aria-label="Calendar sections">
          <button
            type="button"
            role="tab"
            aria-selected={calendarTab === 'events'}
            onClick={() => setCalendarTab('events')}
            className={`px-4 py-3 font-semibold text-sm relative ${
              calendarTab === 'events'
                ? 'text-[var(--gold-text)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            Calendar Events
            {calendarTab === 'events' && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--gold)]" />
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={calendarTab === 'booking-days'}
            onClick={() => setCalendarTab('booking-days')}
            className={`px-4 py-3 font-semibold text-sm relative ${
              calendarTab === 'booking-days'
                ? 'text-[var(--gold-text)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            Booking Days
            {calendarTab === 'booking-days' && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--gold)]" />
            )}
          </button>
        </div>
      </div>

      {/* Booking Days Tab Content */}
      {calendarTab === 'booking-days' && (
        <div>
          <ScheduleSettings
            canEditLimit={user?.role === 'Studio Owner'}
            canCloseDays={user?.role === 'Studio Owner' || user?.role === 'Receptionist'}
          />
        </div>
      )}

      {/* Calendar Events Tab Content */}
      {calendarTab === 'events' && (
        <>
          <PageHeader title="Calendar" subtitle="Appointments by day, week and month" />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 p-1 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)]" role="tablist" aria-label="Calendar view">
          {(['day', 'week', 'month'] as Mode[]).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize ${mode === m ? 'bg-[var(--gold)] text-black' : 'text-[var(--text-muted)] hover:text-[var(--text)]'}`}>
              {m === 'day' ? 'Daily' : m === 'week' ? 'Weekly' : 'Monthly'}
            </button>
          ))}
        </div>
        <button type="button" className={plainButton} onClick={() => move(-1)} aria-label="Previous"><ChevronLeft className="w-4 h-4" /></button>
        <button type="button" className={plainButton} onClick={() => setCursor(new Date())}>Today</button>
        <button type="button" className={plainButton} onClick={() => move(1)} aria-label="Next"><ChevronRight className="w-4 h-4" /></button>
        <h2 className="font-serif text-lg font-bold text-[var(--text)] ml-1">{heading}</h2>
        <label className="ml-auto inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
          <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Show cancelled / expired
        </label>
      </div>

      <div className="flex flex-wrap gap-3 text-[11px] text-[var(--text-muted)]" aria-label="Legend">
        {(['Pending', 'Confirmed', 'Completed', 'Cancelled'] as Booking['status'][]).map((s) => (
          <span key={s} className="inline-flex items-center gap-1.5"><span className={`w-2 h-2 rounded-full ${STATUS_STYLE[s].dot}`} />{s}</span>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-4 gap-5">
        <div className={`${cardClass} p-3 sm:p-4 xl:col-span-3`}>{mode === 'month' ? monthGrid() : mode === 'week' ? weekGrid() : dayList()}</div>
        <aside className={`${cardClass} p-4 space-y-2 h-fit`}>
          <h3 className="font-serif font-bold text-[var(--text)]">Upcoming appointments</h3>
          {upcoming.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">Nothing coming up.</p>
          ) : (
            upcoming.map((b) => (
              <button key={b.id} type="button" onClick={() => onOpenBooking(b)} className="w-full text-left p-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--gold)]/50">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]"><span className={`w-1.5 h-1.5 rounded-full ${STATUS_STYLE[b.status].dot}`} />{b.fullName}</span>
                <span className="block text-[11px] text-[var(--text-muted)]">
                  {new Date(`${b.eventDate}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' })} · {PERIOD_SHORT[b.period ?? 'full_day']} · {b.status}
                </span>
              </button>
            ))
          )}
        </aside>
      </div>
        </>
      )}
    </div>
  );
}
