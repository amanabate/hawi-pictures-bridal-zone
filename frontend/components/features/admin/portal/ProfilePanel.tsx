import React, { useState } from 'react';
import { Shield } from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import PasswordInput from '@/components/ui/PasswordInput';
import { ErrorBox } from '../employees/ui';
import { PageHeader } from './parts';

const fieldClass =
  'w-full px-4 py-2.5 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-sm text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)]';

/** Profile & Password for every login (owner, receptionist and employees). */
export default function ProfilePanel({ name, username, roleLabel, details = [], onSaved }: {
  name: string;
  username: string;
  roleLabel: string;
  details?: Array<[string, string | null | undefined]>;
  onSaved?: (message: string) => void;
}) {
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setDone('');
    if (!form.current || !form.next || !form.confirm) return setError('All fields are required.');
    if (form.next.length < 6) return setError('New password must be at least 6 characters.');
    if (form.next !== form.confirm) return setError('New passwords do not match.');
    setSaving(true);
    try {
      await apiRequest('/api/admin/profile/change-password', {
        method: 'POST',
        body: { current_password: form.current, new_password: form.next, new_password_confirmation: form.confirm }
      });
      setForm({ current: '', next: '', confirm: '' });
      setDone('Password changed.');
      onSaved?.('Password changed successfully');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change the password.');
    } finally {
      setSaving(false);
    }
  };

  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || 'U';

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <PageHeader title="Profile & Password" subtitle="Your account and sign-in password" />

      <div className="p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm space-y-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-full bg-gradient-to-br from-[var(--gold)] to-[#AA771C] flex items-center justify-center text-white font-bold text-lg">{initials}</div>
          <div>
            <h3 className="font-serif text-xl font-bold text-[var(--text)]">{name}</h3>
            <p className="text-sm text-[var(--text-muted)]">{roleLabel}</p>
          </div>
        </div>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          {[['Sign-in name', username] as [string, string], ...details].filter(([, v]) => v).map(([label, value]) => (
            <div key={label}>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{label}</dt>
              <dd className="mt-1 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] break-all">{value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm space-y-4">
        <h3 className="font-serif text-lg font-bold text-[var(--text)] flex items-center gap-2">
          <Shield className="w-4 h-4 text-[var(--gold)]" /> Change Password
        </h3>
        <form className="space-y-4" onSubmit={submit}>
          <ErrorBox message={error} />
          {done && <div role="status" className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-400">{done}</div>}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[var(--text)]" htmlFor="pw-current">Current Password</label>
            <PasswordInput id="pw-current" autoComplete="current-password" value={form.current} onChange={(v) => setForm({ ...form, current: v })} className={fieldClass} placeholder="Enter current password" disabled={saving} />
          </div>
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[var(--text)]" htmlFor="pw-new">New Password</label>
            <PasswordInput id="pw-new" autoComplete="new-password" value={form.next} onChange={(v) => setForm({ ...form, next: v })} className={fieldClass} placeholder="Enter new password (min. 6 characters)" disabled={saving} />
          </div>
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[var(--text)]" htmlFor="pw-confirm">Confirm New Password</label>
            <PasswordInput id="pw-confirm" autoComplete="new-password" value={form.confirm} onChange={(v) => setForm({ ...form, confirm: v })} className={fieldClass} placeholder="Confirm new password" disabled={saving} />
          </div>
          <button type="submit" disabled={saving} className="w-full px-6 py-3 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-[var(--gold)] to-[#AA771C] hover:shadow-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed">
            {saving ? 'Updating…' : 'Update Password'}
          </button>
        </form>
      </div>
    </div>
  );
}
