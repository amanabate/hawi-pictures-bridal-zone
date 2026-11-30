import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, CheckCircle2, ClipboardList, MapPin, PackageMinus, Phone, PlayCircle, Send, Users } from 'lucide-react';
import ReportStockUsageDialog from './ReportStockUsageDialog';
import { eventDateLabel, meApi, MyAssignment, PERIOD_SHORT } from '@/lib/portal';
import { dateLabel } from '@/lib/employees';
import { cardClass, Dialog, ErrorBox, goldButton, inputClass, labelClass, plainButton, Spinner } from '../employees/ui';
import { AssignmentPill, BookingStatusPill, EmptyState, PageHeader } from './parts';

type Filter = 'active' | 'pending' | 'in_progress' | 'completed' | 'all';

/**
 * My Assigned (camera man) / My Bookings (makeup artist): only the signed-in employee's own work.
 * Customer, contact, service, date, place and requirements; no prices or payments.
 */
export default function MyAssignmentsView({ title, focusId, onChanged }: { title: string; focusId?: number | null; onChanged?: () => void }) {
  const [filter, setFilter] = useState<Filter>('active');
  const [rows, setRows] = useState<MyAssignment[] | null>(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<number | null>(focusId ?? null);

  const load = useCallback(() => {
    meApi
      .assignments('all')
      .then(setRows)
      .catch((err) => setError(err instanceof Error ? err.message : 'Could not load your assignments.'));
  }, []);
  useEffect(load, [load]);

  const counts = useMemo(() => {
    const live = (rows ?? []).filter((r) => !['cancelled', 'rejected', 'expired'].includes(r.booking.status));
    return {
      active: live.filter((r) => r.status !== 'completed').length,
      pending: live.filter((r) => r.status === 'pending').length,
      in_progress: live.filter((r) => r.status === 'in_progress').length,
      completed: live.filter((r) => r.status === 'completed').length,
      all: (rows ?? []).length
    };
  }, [rows]);

  const shown = (rows ?? []).filter((r) => {
    const closed = ['cancelled', 'rejected', 'expired'].includes(r.booking.status);
    if (filter === 'all') return true;
    if (closed) return false;
    if (filter === 'active') return r.status !== 'completed';
    return r.status === filter;
  });
  const open = rows?.find((r) => r.id === openId) ?? null;

  const replace = (updated: MyAssignment) => {
    setRows((list) => (list ?? []).map((r) => (r.id === updated.id ? updated : r)));
    onChanged?.();
  };

  const tabs: Array<[Filter, string]> = [['active', 'To do'], ['pending', 'Pending'], ['in_progress', 'In progress'], ['completed', 'Completed'], ['all', 'All']];

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <PageHeader title={title} subtitle="Customers and bookings assigned to you. Open one to see the details and update your progress." />

      <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] w-fit" role="tablist" aria-label="Filter assignments">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={filter === id}
            onClick={() => setFilter(id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${filter === id ? 'bg-[var(--gold)] text-black' : 'text-[var(--text-muted)] hover:text-[var(--text)]'}`}
          >
            {label} <span className="opacity-70">({counts[id]})</span>
          </button>
        ))}
      </div>

      <ErrorBox message={error} />
      {rows === null ? (
        <Spinner />
      ) : shown.length === 0 ? (
        <div className={cardClass}>
          <EmptyState icon={ClipboardList} title="Nothing here" hint="When the studio assigns you to a booking, it appears here and in your notifications." />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {shown.map((a) => (
            <button key={a.id} type="button" onClick={() => setOpenId(a.id)} className={`${cardClass} p-4 text-left hover:border-[var(--gold)]/50 transition-colors space-y-2`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-[var(--text)] truncate">{a.booking.customerName}</div>
                  <div className="text-[11px] font-mono text-[var(--text-muted)]">{a.booking.bookingCode}</div>
                </div>
                <AssignmentPill status={a.status} />
              </div>
              <div className="text-xs text-[var(--text-muted)] space-y-1">
                <div className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" /> {eventDateLabel(a.booking.eventDate)} · {a.booking.timeOfDay || PERIOD_SHORT[a.booking.period]}</div>
                {(a.booking.venue || a.booking.city) && <div className="flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5" /> {[a.booking.venue, a.booking.city].filter(Boolean).join(', ')}</div>}
                <div className="truncate">{a.booking.packageName}</div>
              </div>
              {a.booking.status !== 'confirmed' && <BookingStatusPill status={a.booking.status} />}
            </button>
          ))}
        </div>
      )}

      {open && <AssignmentDetail a={open} onClose={() => setOpenId(null)} onUpdated={replace} />}
    </div>
  );
}

function AssignmentDetail({ a, onClose, onUpdated }: { a: MyAssignment; onClose: () => void; onUpdated: (a: MyAssignment) => void }) {
  const [completing, setCompleting] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const closed = ['cancelled', 'rejected', 'expired'].includes(a.booking.status);
  const work = a.role === 'makeup_artist' ? 'makeup' : 'photography / videography';

  const update = async (status: 'in_progress' | 'completed') => {
    setSaving(true);
    setError('');
    try {
      onUpdated(await meApi.progress(a.id, status, status === 'completed' ? note : undefined));
      setCompleting(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  const b = a.booking;
  return (
    <Dialog title={b.customerName} subtitle={`${b.bookingCode} · ${b.packageName}`} onClose={onClose} labelledBy="assignment-title">
      <div className="flex flex-wrap gap-2">
        <AssignmentPill status={a.status} />
        <BookingStatusPill status={b.status} />
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <Info label="Date and time"><Calendar className="w-3.5 h-3.5" /> {eventDateLabel(b.eventDate)} · {b.timeOfDay || PERIOD_SHORT[b.period]}</Info>
        <Info label="Location"><MapPin className="w-3.5 h-3.5" /> {[b.venue, b.city].filter(Boolean).join(', ') || '—'}</Info>
        <Info label="Phone">
          <Phone className="w-3.5 h-3.5" />
          <a href={`tel:${b.phone}`} className="font-mono text-[var(--gold-text)] hover:underline">{b.phone}</a>
        </Info>
        <Info label="Telegram">
          {b.telegramUsername ? <a className="text-sky-600 hover:underline" href={`https://t.me/${b.telegramUsername}`} target="_blank" rel="noreferrer">@{b.telegramUsername}</a> : 'Phone only'}
        </Info>
        <div className="sm:col-span-2">
          <dt className={labelClass}>{a.role === 'makeup_artist' ? 'Makeup preferences and requirements' : 'Photography requirements'}</dt>
          <dd className="p-3 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] whitespace-pre-line text-[var(--text)]">{b.requirements || 'No special requirements noted.'}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className={labelClass}>Team on this booking</dt>
          <dd className="flex flex-wrap gap-1.5">
            {b.team.map((t, i) => (
              <span key={i} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--card-subtle)] border border-[var(--border)]">
                <Users className="w-3 h-3 text-[var(--gold)]" /> {t.name} · {t.roleLabel}
              </span>
            ))}
          </dd>
        </div>
        <Info label="Assigned">{dateLabel(a.assignedAt, true)}</Info>
        {a.startedAt && <Info label="Started">{dateLabel(a.startedAt, true)}</Info>}
        {a.completedAt && <Info label="Completed">{dateLabel(a.completedAt, true)}{a.completedBy ? ` by ${a.completedBy}` : ''}</Info>}
        {a.completionNote && <Info label="Completion note">{a.completionNote}</Info>}
      </dl>

      <ErrorBox message={error} />
      {closed && a.status !== 'completed' && <p className="text-xs text-[var(--text-muted)]">This booking was {b.status}; there is nothing more to do.</p>}

      {reported && <div role="status" className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-400">{reported}</div>}
      {!closed && !completing && (
        <div className="flex justify-start">
          <button type="button" className={plainButton} onClick={() => setReporting(true)}><PackageMinus className="w-4 h-4" /> Report products used</button>
        </div>
      )}
      {reporting && <ReportStockUsageDialog job={a.role} bookingCode={b.bookingCode} onClose={() => setReporting(false)} onSent={(m) => { setReporting(false); setReported(m); }} />}

      {!closed && a.status !== 'completed' && !completing && (
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {a.status === 'pending' && (
            <button type="button" className={plainButton} disabled={saving} onClick={() => update('in_progress')}>
              <PlayCircle className="w-4 h-4" /> {saving ? 'Saving…' : 'Start work'}
            </button>
          )}
          <button type="button" className={goldButton} disabled={saving} onClick={() => setCompleting(true)}>
            <CheckCircle2 className="w-4 h-4" /> Mark as Completed
          </button>
        </div>
      )}

      {completing && (
        <div className="space-y-2 p-3 rounded-xl border border-[var(--gold)]/40 bg-[var(--gold)]/5">
          <p className="text-xs text-[var(--text)]">Mark the {work} work for <strong>{b.customerName}</strong> as completed? The studio owner is notified, and it cannot be undone from your account.</p>
          <label className={labelClass} htmlFor="complete-note">Completion note (optional)</label>
          <textarea id="complete-note" className={`${inputClass} min-h-20`} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. 420 photos delivered to the editor; drone footage on card 2." />
          <div className="flex justify-end gap-2">
            <button type="button" className={plainButton} disabled={saving} onClick={() => setCompleting(false)}>Cancel</button>
            <button type="button" className={goldButton} disabled={saving} onClick={() => update('completed')}>
              <Send className="w-4 h-4" /> {saving ? 'Submitting…' : 'Submit completion'}
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className={labelClass}>{label}</dt>
      <dd className="flex items-center gap-1.5 text-[var(--text)]">{children}</dd>
    </div>
  );
}
