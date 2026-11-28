import React, { useState } from 'react';
import { Phone, CreditCard, Plus, Trash2, ArrowUp, ArrowDown, Save, Lock, AlertCircle, CheckCircle2, Landmark, Smartphone } from 'lucide-react';
import { PAYMENT_PROVIDERS, PaymentProvider } from '@/data/packages';
import { useStudioContact, saveStudioContact, formatPhone, StudioContact } from '@/lib/studio-contact';
import { notifyDataChanged } from '@/lib/api-client';

const PROVIDER_CODES = Object.keys(PAYMENT_PROVIDERS) as PaymentProvider[];
const MAX_ACCOUNTS = PROVIDER_CODES.length;

const inputClass =
  'w-full px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-xs sm:text-sm text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)] disabled:opacity-70 disabled:cursor-not-allowed';

/**
 * Studio phone numbers and deposit accounts. The owner edits them here; the
 * public site (navbar, footer, booking form, packages, contact section,
 * offline page, call bar) reads the saved values.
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

  const unusedProviders = PROVIDER_CODES.filter((code) => !form.accounts.some((a) => a.provider === code));

  const handleSave = async () => {
    if (!draft) return;
    setIsSaving(true);
    setStatus(null);
    try {
      await saveStudioContact(draft);
      setDraft(null);
      notifyDataChanged();
      setStatus({ kind: 'success', message: 'Saved. The website now shows these numbers and accounts.' });
    } catch (err) {
      setStatus({ kind: 'error', message: err instanceof Error ? err.message : 'Could not save. Please try again.' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {!canEdit && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] text-xs text-[var(--text-muted)]">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>Only the Studio Owner can change phone numbers and deposit accounts.</span>
        </div>
      )}

      {/* Phone numbers */}
      <div className="p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm space-y-4">
        <div>
          <h3 className="font-serif text-lg font-bold text-[var(--text)] flex items-center gap-2">
            <Phone className="w-4 h-4 text-[var(--gold)]" />
            <span>Configured Studio Phone Numbers</span>
          </h3>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Shown in the navbar, footer, call bar, contact section, packages, booking form and offline page.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {form.phones.map((phone, i) => (
            <div key={i} className="p-3.5 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] space-y-2">
              <label className="block text-[11px] font-semibold text-[var(--text-muted)]">
                {i === 0 ? 'Line 1 (main bookings line)' : 'Line 2'} label
                <input
                  className={`${inputClass} mt-1`}
                  value={phone.label}
                  maxLength={60}
                  disabled={!canEdit}
                  onChange={(e) => edit((c) => ((c.phones[i].label = e.target.value), c))}
                />
              </label>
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

      {/* Deposit accounts */}
      <div className="p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm space-y-4">
        <div>
          <h3 className="font-serif text-lg font-bold text-[var(--text)] flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-[var(--gold)]" />
            <span>Deposit Bank & Mobile Accounts</span>
          </h3>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Customers pay their deposit into these accounts. The booking form shows them in this order.
          </p>
        </div>

        <div className="space-y-3">
          {form.accounts.map((account, i) => {
            const info = PAYMENT_PROVIDERS[account.provider];
            return (
              <div key={account.provider} className="p-3.5 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {info.logo ? (
                      <img src={info.logo} alt="" className="w-8 h-8 rounded-full bg-white border border-[var(--border)] p-0.5 object-contain shrink-0" />
                    ) : (
                      <span
                        className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                        style={{ backgroundColor: `${info.accent}1F`, color: info.accent }}
                      >
                        {info.kind === 'mobile' ? <Smartphone className="w-4 h-4" /> : <Landmark className="w-4 h-4" />}
                      </span>
                    )}
                    <span className="text-xs sm:text-sm font-bold text-[var(--text)] truncate">{info.name}</span>
                  </div>
                  {canEdit && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        title="Move up"
                        disabled={i === 0}
                        onClick={() => edit((c) => ([c.accounts[i - 1], c.accounts[i]] = [c.accounts[i], c.accounts[i - 1]], c))}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface)] disabled:opacity-30"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Move down"
                        disabled={i === form.accounts.length - 1}
                        onClick={() => edit((c) => ([c.accounts[i], c.accounts[i + 1]] = [c.accounts[i + 1], c.accounts[i]], c))}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface)] disabled:opacity-30"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Remove account"
                        disabled={form.accounts.length === 1}
                        onClick={() => edit((c) => ({ ...c, accounts: c.accounts.filter((_, j) => j !== i) }))}
                        className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 disabled:opacity-30"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-[11px] font-semibold text-[var(--text-muted)]">
                    Account number
                    <input
                      className={`${inputClass} mt-1 font-mono`}
                      inputMode="numeric"
                      value={account.accountNumber}
                      maxLength={40}
                      disabled={!canEdit}
                      onChange={(e) => edit((c) => ((c.accounts[i].accountNumber = e.target.value), c))}
                    />
                  </label>
                  <label className="block text-[11px] font-semibold text-[var(--text-muted)]">
                    Account holder name
                    <input
                      className={`${inputClass} mt-1`}
                      value={account.accountName}
                      maxLength={120}
                      disabled={!canEdit}
                      onChange={(e) => edit((c) => ((c.accounts[i].accountName = e.target.value), c))}
                    />
                  </label>
                </div>
              </div>
            );
          })}
        </div>

        {canEdit && form.accounts.length < MAX_ACCOUNTS && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-[11px] text-[var(--text-muted)]">Add account:</span>
            {unusedProviders.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() =>
                  edit((c) => ({ ...c, accounts: [...c.accounts, { provider: code, accountName: 'Hawi Pictures & Bridal Zone', accountNumber: '' }] }))
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] hover:border-[var(--gold)] transition-colors"
              >
                <Plus className="w-3 h-3" />
                {PAYMENT_PROVIDERS[code].shortName}
              </button>
            ))}
          </div>
        )}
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
            {isSaving ? 'Saving…' : 'Save Phone Numbers & Accounts'}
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
