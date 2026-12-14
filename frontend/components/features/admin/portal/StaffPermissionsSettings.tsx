import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { staffPermissionsApi } from '@/lib/portal';
import { notifyDataChanged } from '@/lib/api-client';
import { ErrorBox } from '../employees/ui';

/** Settings → Staff permissions (owner). What receptionists may do with customer money. */
export default function StaffPermissionsSettings() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    staffPermissionsApi.get().then((p) => setAllowed(p.receptionist_can_record_payments)).catch((err) => setError(err instanceof Error ? err.message : 'Could not load.'));
  }, []);

  const toggle = async () => {
    if (allowed === null) return;
    setSaving(true);
    setError('');
    try {
      const p = await staffPermissionsApi.update(!allowed);
      setAllowed(p.receptionist_can_record_payments);
      notifyDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-serif text-lg font-bold text-[var(--text)] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--gold)]" /> Staff permissions
          </h3>
          <p className="text-xs text-[var(--text-muted)] mt-1 max-w-xl">
            Receptionists always see customers, bookings and customer payment status. Here you decide whether they may also
            <strong className="text-[var(--text)]"> record customer payments and refunds</strong>. They never see salaries or the Finance & Reports page.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={Boolean(allowed)}
          aria-label="Receptionists may record customer payments"
          disabled={allowed === null || saving}
          onClick={toggle}
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors disabled:opacity-50 ${allowed ? 'bg-[var(--gold)] border-[var(--gold)]' : 'bg-[var(--card-subtle)] border-[var(--border)]'}`}
        >
          <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${allowed ? 'translate-x-6' : 'translate-x-1'}`} />
        </button>
      </div>
      <p className="text-xs font-semibold text-[var(--text)]">
        {allowed === null ? 'Loading…' : allowed ? 'Receptionists can record customer payments.' : 'Only you can record customer payments.'}
      </p>
      <ErrorBox message={error} />
    </div>
  );
}
