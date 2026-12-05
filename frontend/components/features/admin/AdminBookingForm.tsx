import React, { useMemo, useState } from 'react';
import { X, UserPlus, AlertTriangle, Save } from 'lucide-react';
import AvailabilityCalendar from '@/components/booking/AvailabilityCalendar';
import { useManagedPackages } from '@/lib/data-store';
import { usePaymentMethods } from '@/lib/studio-contact';
import { createStudioBooking, Booking } from '@/lib/storage';
import { refreshAvailability, DayInfo } from '@/lib/availability';
import { useAssignableTeam } from '@/lib/portal';
import { ETHIOPIA_COUNTRY_CODE, isValidLocalMobile, toInternationalMobile, toLocalMobileDigits } from '@/lib/phone';
import { formatEthiopian } from '@/lib/ethiopian-calendar';
import { useServerDate } from '@/hooks/use-server-date';

const inputClass =
  'w-full px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-xs sm:text-sm text-[var(--text)] placeholder-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)]';
const labelClass = 'block text-[11px] font-semibold text-[var(--text-muted)] mb-1';

const calendarLabels = {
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
 * Studio-side booking registration (walk-in or phone clients). Saved straight
 * to the server; studio bookings are not limited by booking-day limits, so
 * full or closed days can be chosen after a warning.
 */
export default function AdminBookingForm({ onClose, onCreated, initialCustomer }: {
  onClose: () => void;
  onCreated: (booking: Booking) => void;
  /** Prefill from a registered customer (Customers → New booking). */
  initialCustomer?: { fullName: string; phone: string; telegramUsername?: string | null };
}) {
  const { today } = useServerDate();
  const packages = useManagedPackages().filter((p) => p.status === 'active' && !p.deletedAt);
  const accounts = usePaymentMethods();
  const [fullName, setFullName] = useState(initialCustomer?.fullName ?? '');
  const [phone, setPhone] = useState(initialCustomer?.phone ?? '');
  const [telegram, setTelegram] = useState(initialCustomer?.telegramUsername ?? '');
  const [language, setLanguage] = useState<'en' | 'om' | 'am'>('en');
  const [packageId, setPackageId] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [dayInfo, setDayInfo] = useState<DayInfo | null>(null);
  const [payment, setPayment] = useState('cash');
  const [reference, setReference] = useState('');
  const [status, setStatus] = useState<'pending' | 'confirmed'>('confirmed');
  // Confirmed only: what the client actually paid now. null = the package deposit.
  const [paidDraft, setPaidDraft] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  // Camera men and makeup artists from My Employees; busy = already working that day (studio bookings are full day).
  const team = useAssignableTeam({ date: eventDate || undefined, period: 'full_day' }) ?? [];
  const [staff, setStaff] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const selectedPackage = packages.find((p) => p.id === (packageId || packages[0]?.id));
  // Same rule as the server: the package's own deposit, otherwise 30% of the price.
  const packageDeposit = selectedPackage
    ? Number(String(selectedPackage.depositAmount ?? '').replace(/[^0-9.]/g, '')) || Math.round(selectedPackage.price * 0.3)
    : 0;
  const paidValue = paidDraft ?? String(packageDeposit);
  const paymentOptions = useMemo(
    () => [{ value: 'cash', label: 'Cash (in studio)' }, ...accounts.map((a) => ({ value: a.provider, label: a.name }))],
    [accounts]
  );

  const dayWarning =
    dayInfo?.status === 'closed'
      ? `This day is closed${dayInfo.reason ? ` (${dayInfo.reason})` : ''}. Customers can't book it, but the studio can.`
      : dayInfo && dayInfo.booked >= dayInfo.limit
        ? `This day is already full (${dayInfo.booked}/${dayInfo.limit}). This booking will go over the limit.`
        : '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!fullName.trim()) return setError('Enter the client’s name.');
    if (!isValidLocalMobile(phone)) return setError('Enter a valid Ethiopian mobile number (09… or 9…).');
    const tg = telegram.trim().replace(/^@+/, '');
    if (tg && !/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(tg)) {
      return setError('Telegram username must be 5–32 letters, numbers or underscores, starting with a letter.');
    }
    if (!selectedPackage) return setError('Choose a package.');
    if (!eventDate) return setError('Choose the event date on the calendar.');
    const paid = Number(paidValue);
    if (status === 'confirmed' && (!Number.isFinite(paid) || paid < 0)) return setError('Enter the amount received (0 or more).');
    if (status === 'confirmed' && selectedPackage && paid > selectedPackage.price) {
      return setError(`The amount received can't be more than the package price (${selectedPackage.price.toLocaleString('en-US')} Birr).`);
    }

    setSaving(true);
    try {
      const booking = await createStudioBooking({
        fullName: fullName.trim(),
        phone: toInternationalMobile(phone),
        telegramUsername: tg || undefined,
        packageId: selectedPackage.id,
        eventDate,
        paymentMethod: payment,
        paymentMethodLabel: paymentOptions.find((o) => o.value === payment)?.label ?? payment,
        referenceNumber: reference.trim() || undefined,
        status,
        depositPaid: status === 'confirmed' ? paid : undefined,
        notes: notes.trim() || undefined,
        assignedEmployeeIds: staff,
        language
      });
      refreshAvailability();
      onCreated(booking);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the booking. Please try again.');
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-booking-title"
      className="fixed inset-0 z-50 bg-[var(--overlay-bg)] backdrop-blur-sm overflow-y-auto overscroll-contain"
      onClick={onClose}
    >
      <div className="flex min-h-full items-center justify-center p-3 sm:p-4">
        <form
          onSubmit={handleSubmit}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-3xl bg-[var(--surface)] text-[var(--text)] rounded-3xl border border-[var(--border)] shadow-2xl p-5 sm:p-7 space-y-5"
        >
          <div className="flex items-start justify-between gap-4 border-b border-[var(--border)] pb-4">
            <div>
              <h2 id="admin-booking-title" className="font-serif text-xl sm:text-2xl font-bold flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-[var(--gold)]" /> Register a booking
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-1">For walk-in or phone clients. It is saved straight away and appears in Bookings.</p>
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)]">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Client & package */}
            <div className="space-y-3">
              <div>
                <label className={labelClass} htmlFor="ab-name">Client name (Bride &amp; Groom) *</label>
                <input id="ab-name" className={inputClass} value={fullName} maxLength={255} onChange={(e) => setFullName(e.target.value)} placeholder="e.g. Hanna & Dawit" />
              </div>
              <div>
                <label className={labelClass} htmlFor="ab-phone">Phone *</label>
                <div className="flex items-stretch rounded-xl bg-[var(--input-bg)] border border-[var(--border)] focus-within:ring-2 focus-within:ring-[var(--gold)]">
                  <span className="flex items-center pl-3 pr-2 text-xs font-mono text-[var(--text-muted)] border-r border-[var(--border)]">{ETHIOPIA_COUNTRY_CODE}</span>
                  <input
                    id="ab-phone"
                    type="tel"
                    inputMode="numeric"
                    className="w-full min-w-0 px-3 py-2 bg-transparent rounded-r-xl text-xs sm:text-sm font-mono text-[var(--text)] focus:outline-none"
                    value={phone}
                    onChange={(e) => setPhone(toLocalMobileDigits(e.target.value))}
                    placeholder="09xxxxxxxx"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass} htmlFor="ab-telegram">Telegram (optional)</label>
                  <input id="ab-telegram" className={`${inputClass} font-mono`} value={telegram} maxLength={33} onChange={(e) => setTelegram(e.target.value)} placeholder="@username" />
                </div>
                <div>
                  <label className={labelClass} htmlFor="ab-lang">Client language</label>
                  <select id="ab-lang" className={inputClass} value={language} onChange={(e) => setLanguage(e.target.value as 'en' | 'om' | 'am')}>
                    <option value="en">English</option>
                    <option value="om">Afaan Oromoo</option>
                    <option value="am">Amharic</option>
                  </select>
                </div>
              </div>
              <div>
                <label className={labelClass} htmlFor="ab-package">Package *</label>
                <select id="ab-package" className={inputClass} value={selectedPackage?.id ?? ''} onChange={(e) => {
                  setPackageId(e.target.value);
                  setPaidDraft(null);
                }}>
                  {packages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nameEnglish || p.name} — {p.priceDisplay}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass} htmlFor="ab-payment">Deposit paid by</label>
                  <select id="ab-payment" className={inputClass} value={payment} onChange={(e) => setPayment(e.target.value)}>
                    {paymentOptions.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelClass} htmlFor="ab-ref">Reference no. (optional)</label>
                  <input id="ab-ref" className={`${inputClass} font-mono`} value={reference} maxLength={128} onChange={(e) => setReference(e.target.value)} placeholder="e.g. FT2433…" />
                </div>
              </div>
              <div>
                <span className={labelClass}>Status</span>
                <div className="grid grid-cols-2 gap-2">
                  {(['confirmed', 'pending'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={status === s}
                      onClick={() => setStatus(s)}
                      className={`px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${
                        status === s
                          ? s === 'confirmed'
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-amber-500 text-black border-amber-500'
                          : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {s === 'confirmed' ? 'Confirmed (deposit received)' : 'Pending (awaiting deposit)'}
                    </button>
                  ))}
                </div>
                {status === 'pending' ? (
                  <p className="text-[10px] text-[var(--text-muted)] mt-1">
                    No payment is recorded yet. When you confirm it later, the package deposit ({packageDeposit.toLocaleString('en-US')} Birr) is recorded as received.
                    Pending bookings expire automatically if not confirmed in time.
                  </p>
                ) : (
                  <div className="mt-2">
                    <label className={labelClass} htmlFor="ab-paid">Amount received now (Birr)</label>
                    <div className="flex items-center gap-2">
                      <input
                        id="ab-paid"
                        type="number"
                        min={0}
                        step="1"
                        inputMode="numeric"
                        className={`${inputClass} font-mono`}
                        value={paidValue}
                        onChange={(e) => setPaidDraft(e.target.value)}
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {[
                        { label: `Deposit ${packageDeposit.toLocaleString('en-US')}`, value: packageDeposit },
                        { label: `Full price ${(selectedPackage?.price ?? 0).toLocaleString('en-US')}`, value: selectedPackage?.price ?? 0 },
                        { label: 'Nothing yet', value: 0 }
                      ].map((o) => (
                        <button
                          key={o.label}
                          type="button"
                          onClick={() => setPaidDraft(String(o.value))}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-semibold border transition-colors ${
                            Number(paidValue) === o.value ? 'bg-[var(--gold)] text-black border-[var(--gold)]' : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {o.label}
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-[var(--text-muted)] mt-1">Counted as revenue today in Finance.</p>
                  </div>
                )}
              </div>
            </div>

            {/* Date */}
            <div className="space-y-2">
              <span className={labelClass}>Event date *</span>
              {today ? (
                <AvailabilityCalendar
                  mode="admin"
                  value={eventDate}
                  minDate={today}
                  locale="en-US"
                  labels={calendarLabels}
                  onSelect={(date, info) => {
                    setEventDate(date);
                    setDayInfo(info);
                    setError('');
                  }}
                />
              ) : (
                <div className="h-64 rounded-2xl border border-[var(--border)] bg-[var(--input-bg)] animate-pulse" />
              )}
              {eventDate && (
                <p className="text-xs">
                  <span className="font-mono font-bold">{eventDate}</span>
                  <span className="text-[var(--text-muted)]"> · {formatEthiopian(eventDate)}</span>
                  {dayInfo && dayInfo.status !== 'closed' && (
                    <span className="text-[var(--text-muted)]"> · {dayInfo.booked}/{dayInfo.limit} booked</span>
                  )}
                </p>
              )}
              {dayWarning && (
                <p className="flex items-start gap-1.5 text-[11px] text-amber-700 dark:text-amber-400">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {dayWarning}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div>
              <label className={labelClass} htmlFor="ab-notes">Notes (optional)</label>
              <textarea id="ab-notes" rows={3} className={`${inputClass} resize-y`} value={notes} maxLength={5000} onChange={(e) => setNotes(e.target.value)} placeholder="Special requests or requirements…" />
            </div>
            <div>
              <span className={labelClass}>Assign camera men / makeup artists (optional)</span>
              <div className="flex flex-wrap gap-1.5">
                {team.length === 0 && <span className="text-[11px] text-[var(--text-muted)]">No active camera men or makeup artists yet (add them in My Employees).</span>}
                {team.map((m) => {
                  const on = staff.includes(m.id);
                  const busy = m.busyWith.length > 0;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={on}
                      disabled={busy && !on}
                      onClick={() => setStaff((s) => (on ? s.filter((n) => n !== m.id) : [...s, m.id]))}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                        on ? 'bg-[var(--gold)] text-black border-[var(--gold)]' : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                      title={busy ? `Busy that day: ${m.busyWith.join(', ')}` : m.roleLabel}
                    >
                      {m.name} · {m.roleLabel}{busy ? ' (busy)' : ''}
                    </button>
                  );
                })}
              </div>
              {eventDate && team.some((m) => m.busyWith.length) && <p className="text-[10px] text-[var(--text-muted)] mt-1">“Busy” people already work another booking that day.</p>}
            </div>
          </div>

          {error && (
            <div role="alert" className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 border-t border-[var(--border)]">
            <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl text-xs font-semibold border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold text-black bg-gradient-to-r from-[#D4AF37] to-[#AA771C] hover:opacity-90 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving…' : 'Register booking'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
