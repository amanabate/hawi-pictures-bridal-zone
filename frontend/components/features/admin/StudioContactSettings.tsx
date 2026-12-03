import React, { useState } from 'react';
import { Phone, Save, AlertCircle, CheckCircle2 } from 'lucide-react';
import { useStudioContact, saveStudioContact, formatPhone, StudioContact } from '@/lib/studio-contact';
import { notifyDataChanged } from '@/lib/api-client';

const inputClass =
  'w-full px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-xs sm:text-sm text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)] disabled:opacity-70 disabled:cursor-not-allowed';

/**
 * Studio phone numbers. The owner edits them here; the
 * public site (navbar, footer, call bar, home page, packages, booking form,
 * offline page) reads the saved values. Line titles on the site are translated,
 * so only the numbers are editable; stored labels are kept as they are.
 */
export default function StudioContactSettings({ canEdit }: { canEdit: boolean }) {
  const saved = useStudioContact();
  // null = no unsaved edits; the form shows the saved values.
  const [draft, setDraft] = useState<StudioContact | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [status, setStatus] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);

  const form = draft ?? saved;
  const edit = (change: (current: StudioContact) => StudioContact) => {
    setStatus(null);
    setDraft(change(structuredClone(form)));
  };

  const handleSave = async () => {
    if (!draft) return;
    setIsSaving(true);
    setStatus(null);
    try {
      await saveStudioContact(draft);
      setDraft(null);
      notifyDataChanged();
      setStatus({ kind: 'success', message: 'Saved. The website now shows these numbers.' });
    } catch (err) {
      setStatus({ kind: 'error', message: err instanceof Error ? err.message : 'Could not save. Please try again.' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Phone numbers */}
      <div className="p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm space-y-4">
        <div>
          <h3 className="font-serif text-lg font-bold text-[var(--text)] flex items-center gap-2">
            <Phone className="w-4 h-4 text-[var(--gold)]" />
            <span>Configured Studio Phone Numbers</span>
          </h3>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Shown in the navbar, footer, mobile call bar, home page, packages, booking form and offline page. Line 1 is also used in client Telegram messages.
            {!canEdit && ' Only the Studio Owner can change phone numbers.'}
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {form.phones.map((phone, i) => (
            <div key={i} className="p-3.5 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] space-y-2">
              <div className="text-xs font-bold text-[var(--text)]">
                {i === 0 ? 'Line 1 · Studio & Bookings' : 'Line 2 · Bridal Salon & Gowns'}
              </div>
              <label className="block text-[11px] font-semibold text-[var(--text-muted)]">
                Phone number
                <input
                  className={`${inputClass} mt-1 font-mono`}
                  type="tel"
                  inputMode="tel"
                  value={phone.number}
                  maxLength={20}
                  placeholder="09xxxxxxxx"
                  disabled={!canEdit}
                  onChange={(e) => edit((c) => ((c.phones[i].number = e.target.value), c))}
                />
              </label>
              <div className="text-[10px] text-[var(--text-muted)]">Displays as {formatPhone(phone.number)}</div>
            </div>
          ))}
        </div>
      </div>

      {canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleSave}
            disabled={!draft || isSaving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold text-black bg-gradient-to-r from-[#D4AF37] to-[#AA771C] hover:opacity-90 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Save className="w-3.5 h-3.5" />
            {isSaving ? 'Saving…' : 'Save Phone Numbers'}
          </button>
          {draft && !isSaving && (
            <button
              type="button"
              onClick={() => {
                setDraft(null);
                setStatus(null);
              }}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              Discard changes
            </button>
          )}
          {status && (
            <span
              className={`inline-flex items-center gap-1.5 text-xs ${
                status.kind === 'success' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
              }`}
            >
              {status.kind === 'success' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
              {status.message}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
