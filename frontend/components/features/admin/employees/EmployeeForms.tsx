import React, { useState } from 'react';
import { Copy, Check, KeyRound, Link2 } from 'lucide-react';
import { employeesApi, EmployeeProfile, EmployeeRole, Invitation, invitationLink, parseAmount, ROLE_OPTIONS } from '@/lib/employees';
import { ETHIOPIA_COUNTRY_CODE, isValidLocalMobile, toInternationalMobile, toLocalMobileDigits } from '@/lib/phone';
import { useServerDate } from '@/hooks/use-server-date';
import { Dialog, ErrorBox, goldButton, inputClass, labelClass, plainButton } from './ui';
import PasswordInput from '@/components/ui/PasswordInput';

function PhoneInput({ id, value, onChange, required }: { id: string; value: string; onChange: (v: string) => void; required?: boolean }) {
  return (
    <div className="flex items-stretch rounded-xl bg-[var(--input-bg)] border border-[var(--border)] focus-within:ring-2 focus-within:ring-[var(--gold)]">
      <span className="flex items-center pl-3 pr-2 text-xs font-mono text-[var(--text-muted)] border-r border-[var(--border)]">{ETHIOPIA_COUNTRY_CODE}</span>
      <input
        id={id}
        type="tel"
        inputMode="numeric"
        required={required}
        className="w-full min-w-0 px-3 py-2 bg-transparent rounded-r-xl text-xs sm:text-sm font-mono text-[var(--text)] focus:outline-none"
        value={value}
        onChange={(e) => onChange(toLocalMobileDigits(e.target.value))}
        placeholder="09xxxxxxxx"
      />
    </div>
  );
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1800);
      }}
      className={plainButton}
    >
      {done ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />} {done ? 'Copied' : label}
    </button>
  );
}

/** 12 random characters without look-alikes (0/O, 1/l), generated in the browser. */
function generatePassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint32Array(12));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

export function CreateEmployeeDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (e: EmployeeProfile) => void }) {
  const { today } = useServerDate();
  const [form, setForm] = useState({ fullName: '', phone: '', email: '', role: 'camera_man' as EmployeeRole, salary: '', startDate: '', password: '', confirm: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<EmployeeProfile | null>(null);
  const [showPasswords, setShowPasswords] = useState(false);
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const salary = parseAmount(form.salary);
    if (!form.fullName.trim()) return setError('Enter the employee’s full name.');
    if (!isValidLocalMobile(form.phone)) return setError('Enter a valid Ethiopian mobile number (09… or 9…).');
    if (salary === null) return setError('Enter the monthly salary (0 or more).');
    if (form.password.length < 8) return setError('The password must be at least 8 characters.');
    if (form.password !== form.confirm) return setError('The two passwords do not match.');
    setSaving(true);
    try {
      const employee = await employeesApi.create({
        fullName: form.fullName.trim(),
        phone: toInternationalMobile(form.phone),
        email: form.email.trim() || null,
        role: form.role,
        monthlySalary: salary,
        startDate: form.startDate || today || undefined,
        password: form.password,
        password_confirmation: form.confirm
      });
      setCreated(employee);
      onCreated(employee);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the employee.');
    } finally {
      setSaving(false);
    }
  };

  if (created) {
    return (
      <Dialog title="Employee created" subtitle={`${created.fullName} · ${created.employeeCode}`} onClose={onClose} labelledBy="employee-created-title">
        <div className="space-y-3 text-sm">
          <p>The account is active. Give the employee these sign-in details (the password is not shown again):</p>
          <div className="p-3 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] font-mono text-xs space-y-1">
            <div>Sign-in page: {window.location.origin}/admin</div>
            <div>Username: {created.account?.username}</div>
            <div>Password: {form.password}</div>
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">{created.account?.accessLevel}</p>
          <div className="flex justify-end gap-2">
            <CopyButton text={`Sign in at ${window.location.origin}/admin\nUsername: ${created.account?.username}\nPassword: ${form.password}`} label="Copy details" />
            <button type="button" onClick={onClose} className={goldButton}>Done</button>
          </div>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title="Create employee" subtitle="Creates the login and the employee profile right away (no invitation)." onClose={onClose} labelledBy="create-employee-title">
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className={labelClass} htmlFor="ce-name">Full name *</label>
          <input id="ce-name" className={inputClass} value={form.fullName} maxLength={255} onChange={(e) => set('fullName', e.target.value)} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelClass} htmlFor="ce-phone">Phone number * (used to sign in)</label>
            <PhoneInput id="ce-phone" value={form.phone} onChange={(v) => set('phone', v)} required />
          </div>
          <div>
            <label className={labelClass} htmlFor="ce-email">Email (optional)</label>
            <input id="ce-email" type="email" className={inputClass} value={form.email} maxLength={255} onChange={(e) => set('email', e.target.value)} />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className={labelClass} htmlFor="ce-role">Role *</label>
            <select id="ce-role" className={inputClass} value={form.role} onChange={(e) => set('role', e.target.value)}>
              {ROLE_OPTIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="ce-salary">Monthly salary (Birr) *</label>
            <input id="ce-salary" type="number" min={0} inputMode="numeric" className={`${inputClass} font-mono`} value={form.salary} onChange={(e) => set('salary', e.target.value)} />
          </div>
          <div>
            <label className={labelClass} htmlFor="ce-start">Employment start date</label>
            <input id="ce-start" type="date" className={`${inputClass} [color-scheme:light] dark:[color-scheme:dark]`} value={form.startDate || today || ''} onChange={(e) => set('startDate', e.target.value)} />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelClass} htmlFor="ce-password">Password * (min. 8 characters)</label>
            <PasswordInput id="ce-password" autoComplete="new-password" className={`${inputClass} font-mono`} value={form.password} onChange={(v) => set('password', v)} visible={showPasswords} onVisibleChange={setShowPasswords} />
          </div>
          <div>
            <label className={labelClass} htmlFor="ce-confirm">Confirm password *</label>
            <PasswordInput id="ce-confirm" autoComplete="new-password" className={`${inputClass} font-mono`} value={form.confirm} onChange={(v) => set('confirm', v)} visible={showPasswords} onVisibleChange={setShowPasswords} />
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            const p = generatePassword();
            setForm((f) => ({ ...f, password: p, confirm: p }));
            setShowPasswords(true); // so you can see what you will hand over
          }}
          className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--gold-text)] hover:underline"
        >
          <KeyRound className="w-3.5 h-3.5" /> Generate a strong password
        </button>
        <p className="text-[11px] text-[var(--text-muted)]">
          Employees get a staff login: they see only the bookings assigned to them. They do not get admin or finance access.
        </p>
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={plainButton}>Cancel</button>
          <button type="submit" disabled={saving} className={goldButton}>{saving ? 'Creating…' : 'Create employee'}</button>
        </div>
      </form>
    </Dialog>
  );
}

export function InviteEmployeeDialog({ onClose, onInvited }: { onClose: () => void; onInvited: (i: Invitation) => void }) {
  const [form, setForm] = useState({ name: '', phone: '', email: '', role: 'camera_man' as EmployeeRole, salary: '', days: '7' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<Invitation | null>(null);
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const salary = parseAmount(form.salary);
    if (!form.name.trim()) return setError('Enter the invitee’s name.');
    if (form.phone && !isValidLocalMobile(form.phone)) return setError('Enter a valid Ethiopian mobile number or leave it empty.');
    if (salary === null) return setError('Enter the proposed monthly salary (0 or more).');
    setSaving(true);
    try {
      const invitation = await employeesApi.invite({
        inviteeName: form.name.trim(),
        phone: form.phone ? toInternationalMobile(form.phone) : null,
        email: form.email.trim() || null,
        role: form.role,
        proposedSalary: salary,
        expiresInDays: Number(form.days)
      });
      setCreated(invitation);
      onInvited(invitation);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the invitation.');
    } finally {
      setSaving(false);
    }
  };

  if (created?.token) {
    const link = invitationLink(created.token);
    return (
      <Dialog title="Invitation ready" subtitle={`${created.inviteeName} · ${created.roleLabel}`} onClose={onClose} labelledBy="invite-ready-title">
        <div className="space-y-3 text-sm">
          <p>Send this link to {created.inviteeName} (Telegram, SMS…). It works once and expires on <strong>{new Date(created.expiresAt).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })}</strong>.</p>
          <div className="flex items-center gap-2 p-3 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)]">
            <Link2 className="w-4 h-4 text-[var(--gold)] shrink-0" />
            <code className="text-[11px] break-all flex-1">{link}</code>
          </div>
          <div className="flex justify-end gap-2">
            <CopyButton text={link} label="Copy link" />
            <button type="button" onClick={onClose} className={goldButton}>Done</button>
          </div>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title="Invite employee" subtitle="Creates a single-use link. When they open it and set a password, their account is created with this role and salary." onClose={onClose} labelledBy="invite-employee-title">
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className={labelClass} htmlFor="ie-name">Invitee name *</label>
          <input id="ie-name" className={inputClass} value={form.name} maxLength={255} onChange={(e) => set('name', e.target.value)} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelClass} htmlFor="ie-phone">Phone (optional, locks the link to it)</label>
            <PhoneInput id="ie-phone" value={form.phone} onChange={(v) => set('phone', v)} />
          </div>
          <div>
            <label className={labelClass} htmlFor="ie-email">Email (optional)</label>
            <input id="ie-email" type="email" className={inputClass} value={form.email} maxLength={255} onChange={(e) => set('email', e.target.value)} />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className={labelClass} htmlFor="ie-role">Role *</label>
            <select id="ie-role" className={inputClass} value={form.role} onChange={(e) => set('role', e.target.value)}>
              {ROLE_OPTIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="ie-salary">Proposed monthly salary *</label>
            <input id="ie-salary" type="number" min={0} inputMode="numeric" className={`${inputClass} font-mono`} value={form.salary} onChange={(e) => set('salary', e.target.value)} />
          </div>
          <div>
            <label className={labelClass} htmlFor="ie-days">Link valid for</label>
            <select id="ie-days" className={inputClass} value={form.days} onChange={(e) => set('days', e.target.value)}>
              {['1', '3', '7', '14', '30'].map((d) => <option key={d} value={d}>{d} day{d === '1' ? '' : 's'}</option>)}
            </select>
          </div>
        </div>
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={plainButton}>Cancel</button>
          <button type="submit" disabled={saving} className={goldButton}>{saving ? 'Creating…' : 'Create invitation link'}</button>
        </div>
      </form>
    </Dialog>
  );
}

export { CopyButton, PhoneInput };
