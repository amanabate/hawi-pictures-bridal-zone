import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import { useMonthAvailability, DayInfo } from '@/lib/availability';

export interface CalendarLabels {
  available: string;
  full: string;
  closed: string;
  unavailable: string;
  previousMonth: string;
  nextMonth: string;
  loading: string;
}

interface Props {
  /** Selected date (YYYY-MM-DD) or ''. */
  value: string;
  onSelect: (date: string, info: DayInfo | null) => void;
  /** First selectable date (YYYY-MM-DD); earlier days are greyed out. */
  minDate: string;
  /** customer: only open days with free places can be picked. admin: any day from minDate, with counts. */
  mode?: 'customer' | 'admin';
  /** BCP-47 locale for month and weekday names. */
  locale: string;
  labels: CalendarLabels;
}

const pad = (n: number) => String(n).padStart(2, '0');
const monthKey = (y: number, m: number) => `${y}-${pad(m + 1)}`;

function monthTitle(y: number, m: number, locale: string): string {
  const d = new Date(Date.UTC(y, m, 15));
  try {
    return d.toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  } catch {
    return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }
}

function weekdayNames(locale: string): string[] {
  // 2024-01-01 was a Monday; the calendar starts weeks on Monday.
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(Date.UTC(2024, 0, 1 + i));
    try {
      return d.toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC' });
    } catch {
      return d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
    }
  });
}

/**
 * Month calendar showing which days can still be booked. Customers pick an
 * open day with free places; in admin mode every day from minDate is
 * clickable and shows its booked count against the daily limit.
 */
export default function AvailabilityCalendar({ value, onSelect, minDate, mode = 'customer', locale, labels }: Props) {
  const start = value || minDate;
  const [view, setView] = useState(() => ({ y: Number(start.slice(0, 4)), m: Number(start.slice(5, 7)) - 1 }));
  const key = monthKey(view.y, view.m);
  const data = useMonthAvailability(key);

  const firstWeekday = (new Date(Date.UTC(view.y, view.m, 1)).getUTCDay() + 6) % 7; // Monday = 0
  const daysInMonth = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
  const canGoBack = key > minDate.slice(0, 7);

  const shift = (delta: number) =>
    setView(({ y, m }) => {
      const d = new Date(Date.UTC(y, m + delta, 1));
      return { y: d.getUTCFullYear(), m: d.getUTCMonth() };
    });

  const cells: Array<string | null> = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => `${key}-${pad(i + 1)}`)
  ];

  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--input-bg)] p-3 sm:p-4 select-none">
      <div className="flex items-center justify-between mb-3">
        <button
          type="button"
          onClick={() => shift(-1)}
          disabled={!canGoBack}
          aria-label={labels.previousMonth}
          className="p-2 rounded-lg text-[var(--text)] hover:bg-[var(--card-subtle)] disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className="text-sm font-bold text-[var(--text)] capitalize" aria-live="polite">
          {monthTitle(view.y, view.m, locale)}
        </div>
        <button
          type="button"
          onClick={() => shift(1)}
          aria-label={labels.nextMonth}
          className="p-2 rounded-lg text-[var(--text)] hover:bg-[var(--card-subtle)]"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-1">
        {weekdayNames(locale).map((d) => (
          <div key={d}>{d}</div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1" role="grid">
        {cells.map((date, i) => {
          if (!date) return <div key={`blank-${i}`} />;
          const info = data?.days[date] ?? null;
          const isPast = date < minDate;
          const status = info?.status;
          const selectable =
            !isPast && !!info && (mode === 'admin' || status === 'available');
          const selected = date === value;

          let tone = 'border-[var(--border)] text-[var(--text-muted)] opacity-40';
          let note = '';
          if (!isPast && info) {
            if (status === 'closed') {
              tone = 'border-zinc-400/40 bg-zinc-500/10 text-zinc-500 dark:text-zinc-400';
              note = labels.closed;
            } else if (status === 'full') {
              tone = 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400';
              note = labels.full;
            } else {
              tone = 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:border-emerald-500';
              note = mode === 'admin' ? '' : labels.available;
            }
          }
          if (selected) tone = 'border-[var(--gold)] bg-[var(--gold)] text-black ring-2 ring-[var(--gold)]/40';

          const title = isPast
            ? labels.unavailable
            : info
              ? `${date} · ${note || labels.available}${info.reason ? ` — ${info.reason}` : ''}${mode === 'admin' ? ` · ${info.booked}/${data?.limit}` : ''}`
              : labels.loading;

          return (
            <button
              key={date}
              type="button"
              role="gridcell"
              aria-selected={selected}
              aria-label={title}
              title={title}
              disabled={!selectable}
              onClick={() => onSelect(date, info)}
              className={`relative flex flex-col items-center justify-center rounded-lg border min-h-[44px] sm:min-h-[52px] px-0.5 transition-colors ${tone} ${
                selectable ? 'cursor-pointer' : 'cursor-not-allowed'
              }`}
            >
              <span className="text-xs sm:text-sm font-bold leading-none">{Number(date.slice(8))}</span>
              {mode === 'admin' && info && !isPast ? (
                <span className="mt-0.5 text-[9px] sm:text-[10px] font-semibold leading-none flex items-center gap-0.5">
                  {status === 'closed' ? <Lock className="w-2.5 h-2.5" /> : `${info.booked}/${data?.limit}`}
                </span>
              ) : (
                note && !selected && (
                  <span className="mt-0.5 text-[8px] sm:text-[9px] font-semibold leading-none truncate max-w-full">{note}</span>
                )
              )}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-3 text-[10px] text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/60" />{labels.available}</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-red-500/60" />{labels.full}</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-zinc-500/50" />{labels.closed}</span>
        {!data && <span className="italic">{labels.loading}</span>}
      </div>
    </div>
  );
}
