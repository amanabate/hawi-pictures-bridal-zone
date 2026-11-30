import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import { useAvailabilityForMonths, DayInfo } from '@/lib/availability';
import { useCalendarSystem, setCalendarSystem, CalendarSystem } from '@/lib/calendar-system';
import {
  CalendarLanguage,
  daysInEthiopianMonth,
  ethiopianEraSuffix,
  ethiopianMonthName,
  fromEthiopian,
  shiftEthiopianMonth,
  toEthiopian
} from '@/lib/ethiopian-calendar';

export interface CalendarLabels {
  available: string;
  full: string;
  closed: string;
  unavailable: string;
  previousMonth: string;
  nextMonth: string;
  loading: string;
  /** Full names for the GC / EC switch (tooltips and screen readers). */
  gregorian: string;
  ethiopian: string;
}

interface Props {
  /** Selected date as Gregorian ISO (YYYY-MM-DD) or ''. */
  value: string;
  onSelect: (date: string, info: DayInfo | null) => void;
  /** First selectable date (Gregorian ISO); earlier days are greyed out. */
  minDate: string;
  /** customer: only open days with free places can be picked. admin: any day from minDate, with counts. */
  mode?: 'customer' | 'admin';
  /** BCP-47 locale for Gregorian month and weekday names. */
  locale: string;
  /** Language for Ethiopian month names. */
  lang?: CalendarLanguage;
  labels: CalendarLabels;
}

/** The month on screen, in either calendar. */
type View = { system: 'gc'; year: number; month: number /* 0-11 */ } | { system: 'ec'; year: number; month: number /* 1-13 */ };

const pad = (n: number) => String(n).padStart(2, '0');

function viewFor(system: CalendarSystem, iso: string): View {
  if (system === 'ec') {
    const e = toEthiopian(iso);
    return { system: 'ec', year: e.year, month: e.month };
  }
  return { system: 'gc', year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)) - 1 };
}

/** Gregorian ISO dates of every day in the view, in order. */
function daysOf(view: View): string[] {
  if (view.system === 'ec') {
    return Array.from({ length: daysInEthiopianMonth(view.year, view.month) }, (_, i) => fromEthiopian(view.year, view.month, i + 1));
  }
  const count = new Date(Date.UTC(view.year, view.month + 1, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${view.year}-${pad(view.month + 1)}-${pad(i + 1)}`);
}

function shift(view: View, delta: number): View {
  if (view.system === 'ec') {
    const next = shiftEthiopianMonth(view.year, view.month, delta);
    return { system: 'ec', year: next.year, month: next.month };
  }
  const d = new Date(Date.UTC(view.year, view.month + delta, 1));
  return { system: 'gc', year: d.getUTCFullYear(), month: d.getUTCMonth() };
}

function fmt(iso: string, locale: string, opts: Intl.DateTimeFormatOptions): string {
  const d = new Date(`${iso}T12:00:00Z`);
  try {
    return d.toLocaleDateString(locale, { ...opts, timeZone: 'UTC' });
  } catch {
    return d.toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });
  }
}

function weekdayNames(locale: string): string[] {
  // 2024-01-01 was a Monday; weeks start on Monday.
  return Array.from({ length: 7 }, (_, i) => fmt(`2024-01-${pad(1 + i)}`, locale, { weekday: 'short' }));
}

/**
 * Month calendar showing which days can still be booked, in the Gregorian or
 * Ethiopian calendar (switchable, remembered). Customers pick an open day with
 * free places; in admin mode every day from minDate is clickable and shows its
 * booked count against the daily limit. Values are always Gregorian ISO dates.
 */
export default function AvailabilityCalendar({ value, onSelect, minDate, mode = 'customer', locale, lang = 'en', labels }: Props) {
  const system = useCalendarSystem();
  const [anchor, setAnchor] = useState(value || minDate);
  const [offset, setOffset] = useState(0);

  // The view is the anchor's month in the chosen system, moved by `offset` months.
  const view = useMemo(() => shift(viewFor(system, anchor), offset), [system, anchor, offset]);
  const days = useMemo(() => daysOf(view), [view]);
  const gregorianMonths = useMemo(() => [...new Set(days.map((d) => d.slice(0, 7)))], [days]);
  const data = useAvailabilityForMonths(gregorianMonths);

  const firstDay = days[0];
  const lastDay = days[days.length - 1];
  const leadingBlanks = (new Date(`${firstDay}T12:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  const canGoBack = firstDay > minDate;

  const switchSystem = (next: CalendarSystem) => {
    if (next === system) return;
    // Keep the same days on screen: re-anchor on the selected date, or on the middle of the current view.
    setAnchor(value || days[Math.floor(days.length / 2)]);
    setOffset(0);
    setCalendarSystem(next);
  };

  const title =
    view.system === 'ec'
      ? `${ethiopianMonthName(view.month, lang)} ${view.year} ${ethiopianEraSuffix(lang)}`
      : fmt(firstDay, locale, { month: 'long', year: 'numeric' });
  const subtitle =
    view.system === 'ec'
      ? `${fmt(firstDay, locale, { month: 'short', day: 'numeric' })} – ${fmt(lastDay, locale, { month: 'short', day: 'numeric', year: 'numeric' })}`
      : (() => {
          const a = toEthiopian(firstDay);
          const b = toEthiopian(lastDay);
          const suffix = ethiopianEraSuffix(lang);
          return a.month === b.month
            ? `${ethiopianMonthName(a.month, lang)} ${a.year} ${suffix}`
            : `${ethiopianMonthName(a.month, lang)} – ${ethiopianMonthName(b.month, lang)} ${b.year} ${suffix}`;
        })();

  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--input-bg)] p-3 sm:p-4 select-none">
      {/* GC / EC switch */}
      <div className="flex justify-center mb-3">
        <div role="radiogroup" aria-label={`${labels.gregorian} / ${labels.ethiopian}`} className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
          {(['gc', 'ec'] as const).map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={system === s}
              title={s === 'gc' ? labels.gregorian : labels.ethiopian}
              onClick={() => switchSystem(s)}
              className={`px-3.5 py-1 rounded-full text-[11px] font-bold tracking-wide transition-colors ${
                system === s ? 'bg-[var(--gold)] text-black shadow-sm' : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {s === 'gc' ? 'GC' : 'EC'}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between mb-3">
        <button
          type="button"
          onClick={() => setOffset((o) => o - 1)}
          disabled={!canGoBack}
          aria-label={labels.previousMonth}
          className="p-2 rounded-lg text-[var(--text)] hover:bg-[var(--card-subtle)] disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className="text-center min-w-0" aria-live="polite">
          <div className="text-sm font-bold text-[var(--text)] capitalize">{title}</div>
          <div className="text-[10px] text-[var(--text-muted)] truncate">{subtitle}</div>
        </div>
        <button
          type="button"
          onClick={() => setOffset((o) => o + 1)}
          aria-label={labels.nextMonth}
          className="p-2 rounded-lg text-[var(--text)] hover:bg-[var(--card-subtle)]"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-1">
        {weekdayNames(locale).map((d) => (
          <div key={d} className="truncate">{d}</div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1" role="grid">
        {Array.from({ length: leadingBlanks }, (_, i) => (
          <div key={`blank-${i}`} />
        ))}
        {days.map((date, i) => {
          const info = data?.days[date] ?? null;
          const isPast = date < minDate;
          const status = info?.status;
          const selectable = !isPast && !!info && (mode === 'admin' || status === 'available');
          const selected = date === value;
          const ec = toEthiopian(date);
          const dayNumber = view.system === 'ec' ? i + 1 : Number(date.slice(8));
          // the other calendar's date, small in the corner
          const otherDate =
            view.system === 'ec' ? fmt(date, locale, { month: 'short', day: 'numeric' }) : `${ec.day}`;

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

          const both = `${fmt(date, locale, { day: 'numeric', month: 'long', year: 'numeric' })} · ${ethiopianMonthName(ec.month, lang)} ${ec.day}, ${ec.year} ${ethiopianEraSuffix(lang)}`;
          const title = isPast
            ? `${both} · ${labels.unavailable}`
            : info
              ? `${both} · ${note || labels.available}${info.reason ? ` — ${info.reason}` : ''}${mode === 'admin' ? ` · ${info.booked}/${info.limit}${info.customLimit ? ' (own limit)' : ''}` : ''}`
              : `${both} · ${labels.loading}`;

          return (
            <button
              key={date}
              type="button"
              role="gridcell"
              data-date={date}
              aria-selected={selected}
              aria-label={title}
              title={title}
              disabled={!selectable}
              onClick={() => onSelect(date, info)}
              className={`relative flex flex-col items-center justify-center rounded-lg border min-h-[44px] sm:min-h-[52px] px-0.5 transition-colors ${tone} ${
                selectable ? 'cursor-pointer' : 'cursor-not-allowed'
              }`}
            >
              <span className="absolute top-0.5 right-1 text-[7px] sm:text-[8px] font-medium leading-none opacity-70 max-w-[90%] truncate">
                {otherDate}
              </span>
              <span className="text-xs sm:text-sm font-bold leading-none mt-1">{dayNumber}</span>
              {mode === 'admin' && info && !isPast ? (
                <span className="mt-0.5 text-[9px] sm:text-[10px] font-semibold leading-none flex items-center gap-0.5">
                  {status === 'closed' ? <Lock className="w-2.5 h-2.5" /> : `${info.booked}/${info.limit}${info.customLimit ? '★' : ''}`}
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
