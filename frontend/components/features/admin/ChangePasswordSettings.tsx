import React, { useState } from 'react';
import { Shield, CheckCircle2, AlertCircle } from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import PasswordInput from '@/components/ui/PasswordInput';

const fieldClass =
  'w-full px-4 py-2.5 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-sm text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)] disabled:opacity-70 disabled:cursor-not-allowed';

/** Change Password component for Settings page - available to all users */
export default function ChangePasswordSettings() {
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    
    if (!form.current || !form.next || !form.confirm) {
      return setError('All fields are required.');
    }
    if (form.next.length < 6) {
      return setError('New password must be at least 6 characters.');
    }
    if (form.next !== form.confirm) {
      return setError('New passwords do not match.');
    }
    
    setSaving(true);
    try {
      await apiRequest('/api/admin/profile/change-password', {
        method: 'POST',
        body: { 
          current_password: form.current, 
          new_password: form.next, 
          new_password_confirmation: form.confirm 
        }
      });
      setForm({ current: '', next: '', confirm: '' });
      setSuccess('Password changed successfully. Use your new password at next sign-in.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change the password. Please verify your current password.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm space-y-4">
      <div>
        <h3 className="font-serif text-lg font-bold text-[var(--text)] flex items-center gap-2">
          <Shield className="w-4 h-4 text-[var(--gold)]" />
          <span>Change Password</span>
        </h3>
        <p className="text-xs text-[var(--text-muted)] mt-1">
          Update your sign-in password. You'll need your current password to confirm the change.
        </p>
      </div>

      <form className="space-y-4" onSubmit={submit}>
        {error && (
          <div role="alert" className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400 flex items-start gap-2">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
        
        {success && (
          <div role="status" className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-400 flex items-start gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{success}</span>
          </div>
        )}

        <div className="space-y-2">
          <label className="text-xs font-semibold text-[var(--text)]" htmlFor="settings-pw-current">
            Current Password
          </label>
          <PasswordInput 
            id="settings-pw-current" 
            autoComplete="current-password" 
            value={form.current} 
            onChange={(v) => setForm({ ...form, current: v })} 
            className={fieldClass} 
            placeholder="Enter current password" 
            disabled={saving} 
          />
        </div>

        <div className="space-y-2">
          <label className="text-xs font-semibold text-[var(--text)]" htmlFor="settings-pw-new">
            New Password
          </label>
          <PasswordInput 
            id="settings-pw-new" 
            autoComplete="new-password" 
            value={form.next} 
            onChange={(v) => setForm({ ...form, next: v })} 
            className={fieldClass} 
            placeholder="Enter new password (min. 6 characters)" 
            disabled={saving} 
          />
        </div>

        <div className="space-y-2">
          <label className="text-xs font-semibold text-[var(--text)]" htmlFor="settings-pw-confirm">
            Confirm New Password
          </label>
          <PasswordInput 
            id="settings-pw-confirm" 
            autoComplete="new-password" 
            value={form.confirm} 
            onChange={(v) => setForm({ ...form, confirm: v })} 
            className={fieldClass} 
            placeholder="Confirm new password" 
            disabled={saving} 
          />
        </div>

        <button 
          type="submit" 
          disabled={saving || !form.current || !form.next || !form.confirm} 
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold text-black bg-gradient-to-r from-[#D4AF37] to-[#AA771C] hover:opacity-90 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed transition-all"
        >
          <Shield className="w-3.5 h-3.5" />
          {saving ? 'Updating Password…' : 'Update Password'}
        </button>
      </form>
    </div>
  );
}
