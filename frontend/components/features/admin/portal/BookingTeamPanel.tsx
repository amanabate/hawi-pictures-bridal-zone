import React, { useState } from 'react';
import { Pencil, Users } from 'lucide-react';
import { assignBookingTeam, Booking, updateBookingDetails } from '@/lib/storage';
import { useAssignableTeam } from '@/lib/portal';
import { dateLabel } from '@/lib/employees';
import { ErrorBox, goldButton, inputClass, labelClass, plainButton } from '../employees/ui';
import { AssignmentPill } from './parts';

/**
 * Booking details → Team: who works on the booking, their progress, and who completed it when.
 * The desk can change the team (busy people are flagged; the server refuses clashes).
 */
export function BookingTeamPanel({ booking, canEdit, onSaved }: { booking: Booking; canEdit: boolean; onSaved: (b: Booking, message: string) => void }) {
  const [editing, setEditing] = useState(false);
  const assignments = booking.assignments ?? [];
  const closed = ['Rejected', 'Cancelled', 'Expired'].includes(booking.status);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
          <Users className="w-3.5 h-3.5 text-[var(--gold)]" /> Assigned team
        </h4>
        {canEdit && !closed && !editing && (
          <button type="button" className={plainButton} onClick={() => setEditing(true)}>
            <Pencil className="w-3.5 h-3.5" /> {assignments.length ? 'Change team' : 'Assign'}
          </button>
        )}
      </div>

      {assignments.length === 0 && !editing && (
        <p className="text-xs text-[var(--text-muted)] italic">
          {booking.assignedStaff?.length ? `Staff noted: ${booking.assignedStaff.join(', ')} (not linked to employee accounts).` : 'Nobody is assigned yet.'}
        </p>
      )}

      {assignments.length > 0 && (
        <ul className="space-y-1.5">
          {assignments.map((a) => (
            <li key={a.id} className="p-2.5 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--text)]">{a.employeeName} <span className="font-normal text-[var(--text-muted)]">· {a.roleLabel}</span></span>
                <AssignmentPill status={a.status} />
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mt-1">
                {a.status === 'completed'
                  ? `Completed ${dateLabel(a.completedAt, true)}${a.completedBy ? ` by ${a.completedBy}` : ''}`
                  : a.status === 'in_progress'
                    ? `Started ${dateLabel(a.startedAt, true)}`
                    : `Assigned ${dateLabel(a.assignedAt, true)}`}
              </div>
              {a.completionNote && <div className="text-[11px] text-[var(--text)] mt-1 italic">“{a.completionNote}”</div>}
            </li>
          ))}
        </ul>
      )}

      {editing && <TeamEditor booking={booking} onCancel={() => setEditing(false)} onSaved={(b) => { setEditing(false); onSaved(b, 'Team updated. The employees have been notified.'); }} />}
    </div>
  );
}

function TeamEditor({ booking, onCancel, onSaved }: { booking: Booking; onCancel: () => void; onSaved: (b: Booking) => void }) {
  const team = useAssignableTeam({ bookingId: booking.id });
  const current = (booking.assignments ?? []).map((a) => a.employeeId);
  const locked = new Set((booking.assignments ?? []).filter((a) => a.status === 'completed').map((a) => a.employeeId));
  const [chosen, setChosen] = useState<number[]>(current);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      onSaved(await assignBookingTeam(booking.id, chosen));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the team.');
      setSaving(false);
    }
  };

  return (
    <div className="p-3 rounded-xl border border-[var(--gold)]/40 bg-[var(--gold)]/5 space-y-2">
      {team === null ? (
        <p className="text-xs text-[var(--text-muted)]">Loading the team…</p>
      ) : team.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)]">No active camera men or makeup artists. Add them in My Employees.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {team.map((m) => {
            const on = chosen.includes(m.id);
            const busy = m.busyWith.length > 0 && !current.includes(m.id);
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={on}
                disabled={locked.has(m.id) || (busy && !on)}
                onClick={() => setChosen((c) => (on ? c.filter((x) => x !== m.id) : [...c, m.id]))}
                title={locked.has(m.id) ? 'Completed work stays on the booking' : busy ? `Busy then: ${m.busyWith.join(', ')}` : m.roleLabel}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border disabled:opacity-50 disabled:cursor-not-allowed ${
                  on ? 'bg-[var(--gold)] text-black border-[var(--gold)]' : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {m.name} · {m.roleLabel}{busy ? ` (busy: ${m.busyWith.join(', ')})` : ''}
              </button>
            );
          })}
        </div>
      )}
      <ErrorBox message={error} />
      <div className="flex justify-end gap-2">
        <button type="button" className={plainButton} onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="button" className={goldButton} onClick={save} disabled={saving || team === null}>{saving ? 'Saving…' : 'Save team'}</button>
      </div>
    </div>
  );
}

/** Booking details → edit venue, city, time of day and the client's requirements. */
export function BookingDetailsEditor({ booking, onSaved }: { booking: Booking; onSaved: (b: Booking, message: string) => void }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ venue: booking.venue ?? '', city: booking.city ?? '', timeOfDay: booking.timeOfDay ?? '', notes: booking.notes ?? '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!open) {
    return (
      <button type="button" className={plainButton} onClick={() => setOpen(true)}>
        <Pencil className="w-3.5 h-3.5" /> Edit booking details
      </button>
    );
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const saved = await updateBookingDetails(booking.id, form);
      setOpen(false);
      onSaved(saved, 'Booking details saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="p-3 rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] space-y-2">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label className={labelClass} htmlFor="bd-venue">Venue / location</label>
          <input id="bd-venue" className={inputClass} maxLength={255} value={form.venue} onChange={(e) => setForm({ ...form, venue: e.target.value })} />
        </div>
        <div>
          <label className={labelClass} htmlFor="bd-city">City</label>
          <input id="bd-city" className={inputClass} maxLength={255} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
        </div>
        <div className="sm:col-span-2">
          <label className={labelClass} htmlFor="bd-time">Time</label>
          <input id="bd-time" className={inputClass} maxLength={255} value={form.timeOfDay} onChange={(e) => setForm({ ...form, timeOfDay: e.target.value })} placeholder="e.g. Ceremony 10:00, reception 18:00" />
        </div>
        <div className="sm:col-span-2">
          <label className={labelClass} htmlFor="bd-notes">Requirements (photography, makeup preferences…)</label>
          <textarea id="bd-notes" className={`${inputClass} min-h-20`} maxLength={5000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </div>
      </div>
      <ErrorBox message={error} />
      <div className="flex justify-end gap-2">
        <button type="button" className={plainButton} onClick={() => setOpen(false)} disabled={saving}>Cancel</button>
        <button type="submit" className={goldButton} disabled={saving}>{saving ? 'Saving…' : 'Save details'}</button>
      </div>
    </form>
  );
}
