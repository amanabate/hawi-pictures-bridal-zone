import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Lock, Unlock, Save, AlertCircle, CheckCircle2, RotateCcw } from 'lucide-react';
import AvailabilityCalendar from '@/components/booking/AvailabilityCalendar';
import { apiRequest, notifyDataChanged } from '@/lib/api-client';
import { getDayInfo, refreshAvailability, DayInfo } from '@/lib/availability';
import { useServerDate } from '@/hooks/use-server-date';
import { formatEthiopian } from '@/lib/ethiopian-calendar';

interface Schedule {
  limit: number;
  maxLimit: number;
  closedDates: Array<{ date: string; reason: string | null }>;
  /** Days with their own limit, overriding `limit`. */
  dayLimits: Array<{ date: string; limit: number }>;
}

const inputClass =
  'px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-xs sm:text-sm text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)] disabled:opacity-70 disabled:cursor-not-allowed';

const labels = {
  available: 'Open',
  full: 'Full',
  closed: 'Closed',
  unavailable: 'Past',
  previousMonth: 'Previous month',
  nextMonth: 'Next month',
  loading: 'Loading…',
  gregorian: 'Gregorian calendar (GC)',
  ethiopian: 'Ethiopian calendar (EC)'
};

/**
 * Booking days: how many customer bookings a day takes, overall and for
 * specific days (owner), and which days are closed (owner and receptionist).
 * The customer booking calendar shows the same days as full or closed.
 */
export default function ScheduleSettings({ canEditLimit, canCloseDays }: { canEditLimit: boolean; canCloseDays: boolean }) {
  const { today } = useServerDate();
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [limitDraft, setLimitDraft] = useState<string | null>(null);
  const [selected, setSelected] = useState('');
  const [selectedInfo, setSelectedInfo] = useState<DayInfo | null>(null);
  const [reason, setReason] = useState('');
  const [dayLimitDraft, setDayLimitDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);

  const apply = useCallback((next: Schedule, message?: string) => {
    setSchedule(next);
    refreshAvailability();
    notifyDataChanged();
    if (message) setStatus({ kind: 'success', message });
  }, []);

  const run = async (request: () => Promise<Schedule>, message: string) => {
    setBusy(true);
    setStatus(null);
    try {
      apply(await request(), message);
      return true;
    } catch (err) {
      setStatus({ kind: 'error', message: err instanceof Error ? err.message : 'Could not save. Please try again.' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    apiRequest<Schedule>('/api/admin/schedule')
      .then(setSchedule)
      .catch((err) => setStatus({ kind: 'error', message: err instanceof Error ? err.message : 'Could not load booking days.' }));
  }, []);

  const limitValue = limitDraft ?? String(schedule?.limit ?? '');
  const saveLimit = () =>
    run(
      () => apiRequest<Schedule>('/api/admin/schedule/limit', { method: 'PUT', body: { limit: Number(limitValue) } }),
      `Saved. Each day now takes up to ${limitValue} booking${limitValue === '1' ? '' : 's'}.`
    ).then((ok) => ok && setLimitDraft(null));

  const closeDay = () =>
    run(
      () => apiRequest<Schedule>('/api/admin/schedule/closed-dates', { method: 'POST', body: { date: selected, reason } }),
      `${selected} is now closed to customer bookings.`
    ).then((ok) => {
      if (ok) {
        setReason('');
        setSelectedInfo((i) => (i ? { ...i, status: 'closed', reason: reason || null } : i));
      }
    });

  const reopenDay = (date: string) =>
    run(
      () => apiRequest<Schedule>(`/api/admin/schedule/closed-dates/${date}`, { method: 'DELETE' }),
      `${date} is open for bookings again.`
    ).then((ok) => {
      if (ok && date === selected) setSelectedInfo(getDayInfo(date));
    });

  const setDayLimit = () =>
    run(
      () => apiRequest<Schedule>(`/api/admin/schedule/day-limits/${selected}`, { method: 'PUT', body: { limit: Number(dayLimitDraft) } }),
      `${selected} now takes up to ${dayLimitDraft} booking${dayLimitDraft === '1' ? '' : 's'}.`
    ).then((ok) => ok && setDayLimitDraft(null));

  const clearDayLimit = (date: string) =>
    run(
      () => apiRequest<Schedule>(`/api/admin/schedule/day-limits/${date}`, { method: 'DELETE' }),
      `${date} uses the daily limit again.`
    ).then((ok) => ok && date === selected && setDayLimitDraft(null));

  const upcomingClosed = (schedule?.closedDates ?? []).filter((c) => !today || c.date >= today);
  const upcomingDayLimits = (schedule?.dayLimits ?? []).filter((l) => !today || l.date >= today);
  const isSelectedClosed = upcomingClosed.some((c) => c.date === selected);
  // Worked out from the saved schedule so the panel updates right after a save.
  const selectedOwnLimit = (schedule?.dayLimits ?? []).find((l) => l.date === selected)?.limit ?? null;
  const selectedLimit = selectedOwnLimit ?? schedule?.limit ?? selectedInfo?.limit ?? 0;
  const selectedBooked = selectedInfo?.booked ?? 0;
  const selectedState = isSelectedClosed ? 'Closed' : selectedBooked >= selectedLimit ? 'Full' : 'Open';
  const dayLimitValue = dayLimitDraft ?? String(selectedLimit || '');

  return (
    <div className="p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm space-y-5">
      <div>
        <h3 className="font-serif text-lg font-bold text-[var(--text)] flex items-center gap-2">
          <CalendarDays className="w-4 h-4 text-[var(--gold)]" />
          <span>Booking Days</span>
        </h3>
        <p className="text-xs text-[var(--text-muted)] mt-1">
          Customers can only pick open days on the booking form. A day is full once it has this many pending or confirmed
          bookings; rejected, cancelled and expired bookings free their place. Click a day to give it its own limit or to close
          it. Bookings the studio adds itself are not limited.
        </p>
      </div>

      {/* Daily limit */}
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-[11px] font-semibold text-[var(--text-muted)]">
          Bookings per day
          <input
            type="number"
            min={1}
            max={schedule?.maxLimit ?? 20}
            className={`${inputClass} mt-1 w-28 block font-mono`}
            value={limitValue}
            disabled={!canEditLimit || !schedule}
            onChange={(e) => {
              setStatus(null);
              setLimitDraft(e.target.value);
            }}
          />
        </label>
        {canEditLimit ? (
          <button
            type="button"
            onClick={saveLimit}
            disabled={busy || limitDraft === null || limitDraft === String(schedule?.limit)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold text-black bg-gradient-to-r from-[#D4AF37] to-[#AA771C] hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Save className="w-3.5 h-3.5" />
            Save limit
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] pb-2">
            <Lock className="w-3 h-3" /> Only the Studio Owner can change the limit.
          </span>
        )}
      </div>

      {/* Calendar + selected day */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_260px] gap-4">
        {today ? (
          <AvailabilityCalendar
            mode="admin"
            value={selected}
            minDate={today}
            locale="en-US"
            labels={labels}
            onSelect={(date, info) => {
              setSelected(date);
              setSelectedInfo(info);
              setReason('');
              setDayLimitDraft(null);
              setStatus(null);
            }}
          />
        ) : (
          <div className="h-64 rounded-2xl border border-[var(--border)] bg-[var(--input-bg)] animate-pulse" />
        )}

        <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-subtle)] p-4 space-y-3 text-xs">
          {!selected ? (
            <p className="text-[var(--text-muted)]">Click a day to see its bookings{canCloseDays ? ' or to close it' : ''}.</p>
          ) : (
            <>
              <div>
                <div className="font-mono text-sm font-bold text-[var(--text)]">{selected}</div>
                <div className="text-[11px] text-[var(--text-muted)]">{formatEthiopian(selected)}</div>
                <div className="text-[var(--text-muted)] mt-0.5">
                  {selectedBooked} of {selectedLimit} booked · {selectedState}
                </div>
                {isSelectedClosed && selectedInfo?.reason && <div className="mt-1 italic text-[var(--text)]">“{selectedInfo.reason}”</div>}
              </div>
              {/* This day's own limit */}
              <div className="space-y-1.5 pt-1 border-t border-[var(--border)]">
                <div className="pt-2 text-[11px] font-semibold text-[var(--text-muted)]">
                  Limit for this day{' '}
                  {selectedOwnLimit !== null ? (
                    <span className="text-[var(--gold-text)]">★ own limit</span>
                  ) : (
                    <span>(daily limit: {schedule?.limit ?? '—'})</span>
                  )}
                </div>
                {canEditLimit ? (
                  <>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        max={schedule?.maxLimit ?? 20}
                        aria-label="Limit for this day"
                        className={`${inputClass} w-20 font-mono`}
                        value={dayLimitValue}
                        onChange={(e) => {
                          setStatus(null);
                          setDayLimitDraft(e.target.value);
                        }}
                      />
                      <button
                        type="button"
                        onClick={setDayLimit}
                        disabled={busy || dayLimitDraft === null || dayLimitDraft === String(selectedLimit)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl font-bold text-black bg-gradient-to-r from-[#D4AF37] to-[#AA771C] hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Save className="w-3.5 h-3.5" /> Save
                      </button>
                    </div>
                    {selectedOwnLimit !== null && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => clearDayLimit(selected)}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface)] disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Use daily limit ({schedule?.limit})
                      </button>
                    )}
                    {selectedBooked > Number(dayLimitValue) && Number(dayLimitValue) > 0 && (
                      <p className="text-[10px] text-amber-600 dark:text-amber-400">
                        This day already has {selectedBooked} bookings; a lower limit only stops new ones.
                      </p>
                    )}
                  </>
                ) : (
                  <div className="font-mono font-bold text-[var(--text)]">{selectedLimit}</div>
                )}
              </div>

              {canCloseDays &&
                (isSelectedClosed ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => reopenDay(selected)}
                    className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl font-bold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <Unlock className="w-3.5 h-3.5" /> Reopen this day
                  </button>
                ) : (
                  <>
                    <input
                      className={`${inputClass} w-full`}
                      placeholder="Reason (optional), e.g. Holiday"
                      maxLength={255}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={closeDay}
                      className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl font-bold bg-zinc-700 text-white hover:bg-zinc-800 disabled:opacity-50"
                    >
                      <Lock className="w-3.5 h-3.5" /> Close this day
                    </button>
                    {selectedInfo && selectedInfo.booked > 0 && (
                      <p className="text-[10px] text-amber-600 dark:text-amber-400">
                        This day already has {selectedInfo.booked} booking{selectedInfo.booked > 1 ? 's' : ''}; closing it only stops new ones.
                      </p>
                    )}
                  </>
                ))}
            </>
          )}
        </div>
      </div>

      {/* Days with their own limit */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Days with their own limit</div>
        {upcomingDayLimits.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">None — every day uses the daily limit.</p>
        ) : (
          <ul className="space-y-1.5">
            {upcomingDayLimits.map((l) => (
              <li key={l.date} className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] text-xs">
                <span>
                  <span className="font-mono font-bold text-[var(--text)]">{l.date}</span>
                  <span className="text-[var(--text-muted)]"> · {formatEthiopian(l.date)} — up to {l.limit} booking{l.limit === 1 ? '' : 's'}</span>
                </span>
                {canEditLimit && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => clearDayLimit(l.date)}
                    className="text-[11px] font-semibold text-[var(--gold-text)] hover:underline disabled:opacity-50"
                  >
                    Use daily limit
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Upcoming closed days */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Upcoming closed days</div>
        {upcomingClosed.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">None.</p>
        ) : (
          <ul className="space-y-1.5">
            {upcomingClosed.map((c) => (
              <li key={c.date} className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] text-xs">
                <span>
                  <span className="font-mono font-bold text-[var(--text)]">{c.date}</span>
                  {c.reason && <span className="text-[var(--text-muted)]"> — {c.reason}</span>}
                </span>
                {canCloseDays && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => reopenDay(c.date)}
                    className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline disabled:opacity-50"
                  >
                    Reopen
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {status && (
        <div className={`inline-flex items-center gap-1.5 text-xs ${status.kind === 'success' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
          {status.kind === 'success' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
          {status.message}
        </div>
      )}
    </div>
  );
}
