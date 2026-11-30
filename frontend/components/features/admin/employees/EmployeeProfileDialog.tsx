import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pencil, BadgeCheck, TrendingUp, Power, PauseCircle, History } from 'lucide-react';
import { birr, dateLabel, EmployeeProfile, EmployeeRole, employeesApi, EmploymentStatus, monthLabel, parseAmount, ROLE_OPTIONS, STATUS_LABEL } from '@/lib/employees';
import { isValidLocalMobile, toInternationalMobile, toLocalMobileDigits } from '@/lib/phone';
import { useServerDate } from '@/hooks/use-server-date';
import { ConfirmDialog, Dialog, EmploymentPill, ErrorBox, goldButton, inputClass, labelClass, plainButton, Spinner } from './ui';
import { PhoneInput } from './EmployeeForms';
import SalaryMonthDetail from './SalaryMonthDetail';

export type ProfileSection = 'overview' | 'edit' | 'role' | 'salary' | 'history';

/** Full employee profile with edit, role, salary, status and salary history. */
export default function EmployeeProfileDialog({
  employeeId, initialSection = 'overview', onClose, onChanged, onNotice
}: { employeeId: number; initialSection?: ProfileSection; onClose: () => void; onChanged: () => void; onNotice: (m: string) => void }) {
  const { today } = useServerDate();
  const [profile, setProfile] = useState<EmployeeProfile | null>(null);
  const [section, setSection] = useState<ProfileSection>(initialSection);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const historyRef = useRef<HTMLDivElement>(null);

  const [edit, setEdit] = useState({ fullName: '', phone: '', email: '', startDate: '' });
  const [role, setRole] = useState<EmployeeRole>('camera_man');
  const [salary, setSalary] = useState({ amount: '', effectiveFrom: '', reason: '' });
  const [confirm, setConfirm] = useState<null | { kind: 'salary' } | { kind: 'status'; to: EmploymentStatus }>(null);

  const load = useCallback(
    () =>
      employeesApi
        .get(employeeId)
        .then((p) => {
          setProfile(p);
          setEdit({ fullName: p.fullName, phone: toLocalMobileDigits(p.phone), email: p.email ?? '', startDate: p.startDate });
          setRole(p.role);
          setError('');
        })
        .catch((err) => setError(err instanceof Error ? err.message : 'Could not load the employee.')),
    [employeeId]
  );
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (section === 'history' && profile) historyRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [section, profile]);

  const save = async (body: Record<string, unknown>, message: string) => {
    setBusy(true);
    setError('');
    try {
      const p = await employeesApi.update(employeeId, body);
      setProfile(p);
      onNotice(message);
      onChanged();
      setSection('overview');
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const firstOfMonth = today ? `${today.slice(0, 7)}-01` : '';
  const salaryValue = parseAmount(salary.amount);

  const tabs: Array<[ProfileSection, string, React.ElementType]> = [
    ['overview', 'Profile', BadgeCheck],
    ['edit', 'Edit', Pencil],
    ['role', 'Change role', BadgeCheck],
    ['salary', 'Update salary', TrendingUp],
    ['history', 'Salary history', History]
  ];

  return (
    <Dialog
      title={profile ? profile.fullName : 'Employee'}
      subtitle={profile ? `${profile.employeeCode} · ${profile.roleLabel}` : undefined}
      onClose={onClose}
      wide
      labelledBy="employee-profile-title"
    >
      {!profile ? (
        error ? <ErrorBox message={error} /> : <Spinner />
      ) : (
        <div className="space-y-4">
          <div role="tablist" aria-label="Employee sections" className="flex gap-1 overflow-x-auto border-b border-[var(--border)]">
            {tabs.map(([id, label, Icon]) => (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={section === id}
                onClick={() => setSection(id)}
                className={`relative inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold whitespace-nowrap ${section === id ? 'text-[var(--gold-text)]' : 'text-[var(--text-muted)] hover:text-[var(--text)]'}`}
              >
                <Icon className="w-3.5 h-3.5" /> {label}
                {section === id && <span className="absolute left-2 right-2 -bottom-px h-0.5 rounded-full bg-[var(--gold)]" />}
              </button>
            ))}
          </div>
          <ErrorBox message={error} />

          {section === 'overview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
                {[
                  ['Employee ID', profile.employeeCode],
                  ['Role', profile.roleLabel],
                  ['Monthly salary', birr(profile.monthlySalary)],
                  ['Joined', dateLabel(profile.startDate)],
                  ['Phone', profile.phone],
                  ['Email', profile.email ?? '—'],
                  ['Owed (all months)', birr(profile.totalOutstanding)],
                  ['Sign-in', profile.account ? `${profile.account.username} · ${profile.account.canSignIn ? 'allowed' : 'blocked'}` : 'No login']
                ].map(([label, value]) => (
                  <div key={label} className="p-3 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] min-w-0">
                    <div className="text-[10px] text-[var(--text-muted)]">{label}</div>
                    <div className="font-semibold break-words">{value}</div>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-[var(--text-muted)]">Employment status:</span>
                <EmploymentPill status={profile.status} />
                {profile.status !== 'active' && (
                  <button type="button" onClick={() => setConfirm({ kind: 'status', to: 'active' })} className={plainButton}><Power className="w-3.5 h-3.5" /> Activate</button>
                )}
                {profile.status === 'active' && (
                  <>
                    <button type="button" onClick={() => setConfirm({ kind: 'status', to: 'inactive' })} className={plainButton}><Power className="w-3.5 h-3.5" /> Deactivate</button>
                    <button type="button" onClick={() => setConfirm({ kind: 'status', to: 'suspended' })} className={plainButton}><PauseCircle className="w-3.5 h-3.5" /> Suspend</button>
                  </>
                )}
              </div>
              {profile.account && <p className="text-[11px] text-[var(--text-muted)]">Access: {profile.account.accessLevel}</p>}
            </div>
          )}

          {section === 'edit' && (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!edit.fullName.trim()) return setError('Enter the full name.');
                if (!isValidLocalMobile(edit.phone)) return setError('Enter a valid Ethiopian mobile number.');
                void save(
                  { fullName: edit.fullName.trim(), phone: toInternationalMobile(edit.phone), email: edit.email.trim() || null, startDate: edit.startDate },
                  `${edit.fullName.trim()}’s details were updated.`
                );
              }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelClass} htmlFor="ep-name">Full name</label>
                  <input id="ep-name" className={inputClass} value={edit.fullName} onChange={(e) => setEdit({ ...edit, fullName: e.target.value })} />
                </div>
                <div>
                  <label className={labelClass} htmlFor="ep-phone">Phone (sign-in)</label>
                  <PhoneInput id="ep-phone" value={edit.phone} onChange={(v) => setEdit({ ...edit, phone: v })} />
                </div>
                <div>
                  <label className={labelClass} htmlFor="ep-email">Email (optional)</label>
                  <input id="ep-email" type="email" className={inputClass} value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} />
                </div>
                <div>
                  <label className={labelClass} htmlFor="ep-start">Employment start date</label>
                  <input id="ep-start" type="date" className={`${inputClass} [color-scheme:light] dark:[color-scheme:dark]`} value={edit.startDate} onChange={(e) => setEdit({ ...edit, startDate: e.target.value })} />
                </div>
              </div>
              <div className="flex justify-end"><button type="submit" disabled={busy} className={goldButton}>{busy ? 'Saving…' : 'Save details'}</button></div>
            </form>
          )}

          {section === 'role' && (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (role === profile.role) return setError('Choose a different role.');
                void save({ role }, `${profile.fullName} is now ${ROLE_OPTIONS.find((r) => r.value === role)?.label}.`);
              }}
            >
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {ROLE_OPTIONS.map((r) => (
                  <button
                    key={r.value}
                    type="button"
                    aria-pressed={role === r.value}
                    onClick={() => setRole(r.value)}
                    className={`px-3 py-3 rounded-xl border text-xs font-semibold ${role === r.value ? 'bg-[var(--gold)] text-black border-[var(--gold)]' : 'border-[var(--border)] text-[var(--text)] hover:bg-[var(--card-subtle)]'}`}
                  >
                    {r.label}
                    {profile.role === r.value && <span className="block text-[10px] font-normal opacity-70">current</span>}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">The job role does not change sign-in access: every employee keeps a staff login.</p>
              <div className="flex justify-end"><button type="submit" disabled={busy || role === profile.role} className={goldButton}>{busy ? 'Saving…' : 'Save role'}</button></div>
            </form>
          )}

          {section === 'salary' && (
            <div className="space-y-4">
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  setError('');
                  if (salaryValue === null) return setError('Enter the new monthly salary (0 or more).');
                  const eff = salary.effectiveFrom || firstOfMonth;
                  if (eff < firstOfMonth) return setError('A salary change cannot start in a past month.');
                  setConfirm({ kind: 'salary' });
                }}
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className={labelClass} htmlFor="es-amount">New monthly salary (Birr)</label>
                    <input id="es-amount" type="number" min={0} inputMode="numeric" className={`${inputClass} font-mono`} value={salary.amount} placeholder={String(profile.monthlySalary ?? '')} onChange={(e) => setSalary({ ...salary, amount: e.target.value })} />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="es-from">Effective from</label>
                    <input id="es-from" type="date" min={firstOfMonth} className={`${inputClass} [color-scheme:light] dark:[color-scheme:dark]`} value={salary.effectiveFrom || firstOfMonth} onChange={(e) => setSalary({ ...salary, effectiveFrom: e.target.value })} />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="es-reason">Reason</label>
                    <input id="es-reason" className={inputClass} maxLength={255} value={salary.reason} placeholder="e.g. Promotion" onChange={(e) => setSalary({ ...salary, reason: e.target.value })} />
                  </div>
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">
                  The new salary applies from the effective date’s month on. Earlier months keep the salary that applied then; nothing is overwritten.
                </p>
                <div className="flex justify-end"><button type="submit" className={goldButton}>Review change</button></div>
              </form>
              <div className="rounded-xl border border-[var(--border)] overflow-hidden">
                <div className="px-3 py-2 bg-[var(--card-subtle)] text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Salary changes</div>
                <ul className="divide-y divide-[var(--border)] text-xs">
                  {profile.salaryHistory.map((r, i) => (
                    <li key={r.id} className="px-3 py-2 flex flex-wrap justify-between gap-2">
                      <span>
                        <span className="font-bold tabular-nums">{birr(r.amount)}</span>
                        <span className="text-[var(--text-muted)]"> from {dateLabel(r.effectiveFrom)}{i === 0 ? ' (latest)' : ''}</span>
                        {r.reason && <span className="block text-[var(--text-muted)] italic">“{r.reason}”</span>}
                      </span>
                      <span className="text-[10px] text-[var(--text-muted)]">{r.changedBy ? `by ${r.changedBy} · ` : ''}{dateLabel(r.changedAt, true)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {section === 'history' && (
            <div ref={historyRef} className="space-y-2">
              <p className="text-[11px] text-[var(--text-muted)]">
                Read-only history: pick any month to see its salary, payments, withdrawals, adjustments and balance.
                {profile.monthsWithRecords.length > 0 && ` Months on record: ${profile.monthsWithRecords.map(monthLabel).join(', ')}.`}
              </p>
              <SalaryMonthDetail employeeId={profile.id} initialMonth={today ? today.slice(0, 7) : profile.startDate.slice(0, 7)} onNotice={onNotice} onChanged={() => { void load(); onChanged(); }} />
            </div>
          )}
        </div>
      )}

      {confirm?.kind === 'salary' && profile && (
        <ConfirmDialog
          title="Confirm salary change"
          confirmLabel="Change salary"
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            setBusy(true);
            try {
              const p = await employeesApi.changeSalary(profile.id, {
                amount: salaryValue!, effectiveFrom: salary.effectiveFrom || firstOfMonth, reason: salary.reason.trim() || undefined
              });
              setProfile(p);
              setSalary({ amount: '', effectiveFrom: '', reason: '' });
              onNotice(`${profile.fullName}’s salary is ${birr(salaryValue!)} from ${dateLabel(salary.effectiveFrom || firstOfMonth)}.`);
              onChanged();
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Could not change the salary.');
            } finally {
              setBusy(false);
              setConfirm(null);
            }
          }}
          message={
            <p>
              Change <strong>{profile.fullName}</strong>’s monthly salary from {birr(profile.monthlySalary)} to <strong>{birr(salaryValue)}</strong>,
              effective {dateLabel(salary.effectiveFrom || firstOfMonth)}? Earlier months are not affected.
            </p>
          }
        />
      )}
      {confirm?.kind === 'status' && profile && (
        <ConfirmDialog
          title={`${confirm.to === 'active' ? 'Activate' : confirm.to === 'inactive' ? 'Deactivate' : 'Suspend'} ${profile.fullName}?`}
          confirmLabel={STATUS_LABEL[confirm.to] === 'Active' ? 'Activate' : confirm.to === 'inactive' ? 'Deactivate' : 'Suspend'}
          danger={confirm.to !== 'active'}
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            await save({ status: confirm.to }, `${profile.fullName} is now ${STATUS_LABEL[confirm.to].toLowerCase()}.`);
            setConfirm(null);
          }}
          message={
            confirm.to === 'active'
              ? <p>They can sign in again and are included in salary months from now on.</p>
              : <p>They will be signed out and cannot sign in, and new salary months will not include them. Their history and any money still owed are kept.</p>
          }
        />
      )}
    </Dialog>
  );
}
