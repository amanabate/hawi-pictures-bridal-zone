import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { CheckCircle2, CircleAlert, Loader2, UserPlus } from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import { ETHIOPIA_COUNTRY_CODE, isValidLocalMobile, toInternationalMobile, toLocalMobileDigits } from '@/lib/phone';
import { usePageMeta } from '@/hooks/use-page-meta';
import PasswordInput from '@/components/ui/PasswordInput';

interface InvitationInfo {
  inviteeName: string;
  phone: string | null;
  email: string | null;
  roleLabel: string;
  expiresAt: string;
}

const inputClass =
  'w-full px-4 py-2.5 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-sm text-[var(--text)] placeholder-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)]';
const labelClass = 'block text-xs font-semibold text-[var(--text)] mb-1';

/** /join/:token — an invited employee creates their account (single-use, expiring link). */
export default function JoinPage() {
  const { token = '' } = useParams();
  usePageMeta('Join the Hawi team', 'Accept your invitation to the Hawi Pictures & Bridal Zone team.');
  const [info, setInfo] = useState<InvitationInfo | null>(null);
  const [problem, setProblem] = useState('');
  const [form, setForm] = useState({ fullName: '', phone: '', email: '', password: '', confirm: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [joined, setJoined] = useState<{ employeeCode: string; fullName: string; roleLabel: string; username: string } | null>(null);

  useEffect(() => {
    apiRequest<InvitationInfo>(`/api/public/invitations/${encodeURIComponent(token)}`, { auth: false })
      .then((i) => {
        setInfo(i);
        setForm((f) => ({ ...f, fullName: i.inviteeName, phone: i.phone ? toLocalMobileDigits(i.phone) : '', email: i.email ?? '' }));
      })
      .catch((err) => setProblem(err instanceof Error ? err.message : 'This invitation link is not valid.'));
  }, [token]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!form.fullName.trim()) return setError('Enter your full name.');
    if (!isValidLocalMobile(form.phone)) return setError('Enter a valid Ethiopian mobile number.');
    if (form.password.length < 8) return setError('Choose a password of at least 8 characters.');
    if (form.password !== form.confirm) return setError('The two passwords do not match.');
    setSaving(true);
    try {
      const result = await apiRequest<{ employeeCode: string; fullName: string; roleLabel: string; username: string }>(
        `/api/public/invitations/${encodeURIComponent(token)}/accept`,
        {
          method: 'POST',
          auth: false,
          body: { fullName: form.fullName.trim(), phone: toInternationalMobile(form.phone), email: form.email.trim() || null, password: form.password, password_confirmation: form.confirm }
        }
      );
      setJoined(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create your account.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="min-h-[70vh] flex items-center justify-center px-4 py-16 bg-[var(--bg)]">
      <div className="w-full max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-3xl shadow-xl p-6 sm:p-8 space-y-5">
        {joined ? (
          <div className="text-center space-y-3">
            <CheckCircle2 className="w-12 h-12 mx-auto text-emerald-500" />
            <h1 className="font-serif text-2xl font-bold text-[var(--text)]">Welcome to the team, {joined.fullName}!</h1>
            <p className="text-sm text-[var(--text-muted)]">Your account is ready. Employee ID <strong className="text-[var(--text)]">{joined.employeeCode}</strong> · {joined.roleLabel}</p>
            <p className="text-sm text-[var(--text-muted)]">Sign in with your phone number <span className="font-mono text-[var(--text)]">{joined.username}</span> and the password you chose.</p>
            <Link to="/admin" className="inline-flex px-5 py-2.5 rounded-xl text-sm font-bold text-black bg-gradient-to-r from-[#D4AF37] to-[#AA771C]">Go to sign in</Link>
          </div>
        ) : problem ? (
          <div className="text-center space-y-3">
            <CircleAlert className="w-12 h-12 mx-auto text-amber-500" />
            <h1 className="font-serif text-2xl font-bold text-[var(--text)]">Invitation unavailable</h1>
            <p className="text-sm text-[var(--text-muted)]">{problem}</p>
            <Link to="/" className="text-sm font-semibold text-[var(--gold-text)] hover:underline">Back to the website</Link>
          </div>
        ) : !info ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-[var(--text-muted)]"><Loader2 className="w-4 h-4 animate-spin" /> Checking your invitation…</div>
        ) : (
          <>
            <div className="text-center space-y-1">
              <UserPlus className="w-10 h-10 mx-auto text-[var(--gold)]" />
              <h1 className="font-serif text-2xl font-bold text-[var(--text)]">Join Hawi Pictures &amp; Bridal Zone</h1>
              <p className="text-sm text-[var(--text-muted)]">
                You’re invited as <strong className="text-[var(--text)]">{info.roleLabel}</strong>. This link works once and expires{' '}
                {new Date(info.expiresAt).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })}.
              </p>
            </div>
            <form onSubmit={submit} className="space-y-3">
              <div>
                <label className={labelClass} htmlFor="join-name">Full name</label>
                <input id="join-name" className={inputClass} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
              </div>
              <div>
                <label className={labelClass} htmlFor="join-phone">Phone number (you’ll sign in with it)</label>
                <div className="flex items-stretch rounded-xl bg-[var(--input-bg)] border border-[var(--border)] focus-within:ring-2 focus-within:ring-[var(--gold)]">
                  <span className="flex items-center pl-3 pr-2 text-xs font-mono text-[var(--text-muted)] border-r border-[var(--border)]">{ETHIOPIA_COUNTRY_CODE}</span>
                  <input id="join-phone" type="tel" inputMode="numeric" readOnly={Boolean(info.phone)} className="w-full min-w-0 px-3 py-2.5 bg-transparent rounded-r-xl text-sm font-mono text-[var(--text)] focus:outline-none" value={form.phone} onChange={(e) => setForm({ ...form, phone: toLocalMobileDigits(e.target.value) })} placeholder="09xxxxxxxx" />
                </div>
              </div>
              <div>
                <label className={labelClass} htmlFor="join-email">Email (optional)</label>
                <input id="join-email" type="email" className={inputClass} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelClass} htmlFor="join-password">Password (min. 8)</label>
                  <PasswordInput id="join-password" autoComplete="new-password" className={inputClass} value={form.password} onChange={(v) => setForm({ ...form, password: v })} />
                </div>
                <div>
                  <label className={labelClass} htmlFor="join-confirm">Confirm password</label>
                  <PasswordInput id="join-confirm" autoComplete="new-password" className={inputClass} value={form.confirm} onChange={(v) => setForm({ ...form, confirm: v })} />
                </div>
              </div>
              {error && <div role="alert" className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400">{error}</div>}
              <button type="submit" disabled={saving} className="w-full py-3 rounded-xl text-sm font-bold text-black bg-gradient-to-r from-[#D4AF37] to-[#AA771C] hover:opacity-90 disabled:opacity-50">
                {saving ? 'Creating your account…' : 'Create my account'}
              </button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
