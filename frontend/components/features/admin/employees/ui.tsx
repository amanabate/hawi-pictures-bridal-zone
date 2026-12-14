import React from 'react';
import { X, CircleAlert, CircleDashed, CheckCircle2, Loader2 } from 'lucide-react';
import { EmploymentStatus, SalaryStatus, STATUS_LABEL } from '@/lib/employees';

/** Small building blocks shared by the My Employees pages (same tokens as the rest of the dashboard). */

export const inputClass =
  'w-full px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-xs sm:text-sm text-[var(--text)] placeholder-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)] disabled:opacity-60';
export const labelClass = 'block text-[11px] font-semibold text-[var(--text-muted)] mb-1';
export const goldButton =
  'inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-black bg-gradient-to-r from-[#D4AF37] to-[#AA771C] hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed';
export const plainButton =
  'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-[var(--border)] text-[var(--text)] hover:bg-[var(--card-subtle)] disabled:opacity-50';
export const cardClass = 'rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm';

export function Dialog({
  title, subtitle, onClose, children, wide = false, labelledBy
}: { title: string; subtitle?: string; onClose: () => void; children: React.ReactNode; wide?: boolean; labelledBy: string }) {
  return (
    <div role="dialog" aria-modal="true" aria-labelledby={labelledBy} className="fixed inset-0 z-50 bg-[var(--overlay-bg)] backdrop-blur-sm overflow-y-auto overscroll-contain" onClick={onClose}>
      <div className="flex min-h-full items-center justify-center p-3 sm:p-4">
        <div
          onClick={(e) => e.stopPropagation()}
          className={`w-full ${wide ? 'max-w-4xl' : 'max-w-lg'} bg-[var(--surface)] text-[var(--text)] rounded-3xl border border-[var(--border)] shadow-2xl p-5 sm:p-6 space-y-4`}
        >
          <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] pb-3">
            <div className="min-w-0">
              <h3 id={labelledBy} className="font-serif text-lg sm:text-xl font-bold">{title}</h3>
              {subtitle && <p className="text-xs text-[var(--text-muted)] mt-0.5">{subtitle}</p>}
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)]">
              <X className="w-5 h-5" />
            </button>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

export function ErrorBox({ message }: { message: string }) {
  if (!message) return null;
  return <div role="alert" className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400">{message}</div>;
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 p-8 text-xs text-[var(--text-muted)]" role="status">
      <Loader2 className="w-4 h-4 animate-spin" /> {label}
    </div>
  );
}

const SALARY_PILL: Record<SalaryStatus, { label: string; cls: string; Icon: React.ElementType }> = {
  unpaid: { label: 'Unpaid', cls: 'bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/30', Icon: CircleAlert },
  partially_paid: { label: 'Partially paid', cls: 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30', Icon: CircleDashed },
  fully_paid: { label: 'Fully paid', cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30', Icon: CheckCircle2 }
};

export function SalaryStatusPill({ status }: { status: SalaryStatus }) {
  const { label, cls, Icon } = SALARY_PILL[status];
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold whitespace-nowrap ${cls}`}>
      <Icon className="w-3 h-3" /> {label}
    </span>
  );
}

const EMP_PILL: Record<EmploymentStatus, string> = {
  active: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  inactive: 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border-zinc-500/30',
  suspended: 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30'
};

export function EmploymentPill({ status }: { status: EmploymentStatus }) {
  return <span className={`inline-flex px-2 py-0.5 rounded-full border text-[10px] font-bold ${EMP_PILL[status]}`}>{STATUS_LABEL[status]}</span>;
}

/** Confirmation step for sensitive actions (salary money, deactivation…). */
export function ConfirmDialog({
  title, message, confirmLabel, busy, onConfirm, onCancel, danger = false
}: { title: string; message: React.ReactNode; confirmLabel: string; busy?: boolean; onConfirm: () => void; onCancel: () => void; danger?: boolean }) {
  return (
    <Dialog title={title} onClose={onCancel} labelledBy="confirm-dialog-title">
      <div className="text-sm text-[var(--text)] space-y-2">{message}</div>
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onCancel} className={plainButton} disabled={busy}>Cancel</button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className={danger ? 'inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50' : goldButton}
        >
          {busy ? 'Saving…' : confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}
