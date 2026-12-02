import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Receipt } from 'lucide-react';
import { birr, dateLabel, employeesApi, EmployeeSalaryMonth, monthLabel, parseAmount, SalaryTxType, shiftMonth, TX_LABEL } from '@/lib/employees';
import { usePaymentMethods } from '@/lib/studio-contact';
import { useServerDate } from '@/hooks/use-server-date';
import { notifyDataChanged } from '@/lib/api-client';
import { ConfirmDialog, Dialog, ErrorBox, goldButton, inputClass, labelClass, plainButton, SalaryStatusPill, Spinner } from './ui';

/** Record Payment / Withdrawal form for one month, with a confirmation step. */
function RecordTransactionDialog({
  detail, onClose, onSaved
}: { detail: EmployeeSalaryMonth; onClose: () => void; onSaved: (d: EmployeeSalaryMonth, message: string) => void }) {
  const record = detail.record!;
  const accounts = usePaymentMethods();
  const { today } = useServerDate();
  const [type, setType] = useState<SalaryTxType>('payment');
  const [amount, setAmount] = useState(String(record.remaining || ''));
  const [date, setDate] = useState('');
  const [method, setMethod] = useState('cash');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  // one id per form: a double-submitted form records a single transaction
  const [requestId] = useState(() => crypto.randomUUID());

  const isAdjustment = type === 'adjustment';
  const value = parseAmount(amount, isAdjustment);
  const txDate = date || today || '';

  const review = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (value === null || value === 0) return setError(isAdjustment ? 'Enter a non-zero amount (negative for a deduction).' : 'Enter an amount greater than 0.');
    if (!isAdjustment && value > record.remaining) {
      return setError(`That is more than the ${birr(record.remaining)} still owed for ${monthLabel(detail.month)}. To pay more, first record a Salary Adjustment (bonus) with a reason.`);
    }
    if (isAdjustment && !description.trim()) return setError('A reason is required for a salary adjustment.');
    if (isAdjustment && record.baseSalary + record.adjustments + value < record.paid) {
      return setError(`A deduction cannot bring ${monthLabel(detail.month)} below the ${birr(record.paid)} already paid.`);
    }
    if (!txDate) return setError('Choose the transaction date.');
    if (today && txDate > today) return setError('The transaction date cannot be in the future.');
    setReviewing(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      const updated = await employeesApi.recordTransaction(record.salaryMonthId, {
        type, amount: value, date: txDate, method: isAdjustment ? null : method, description: description.trim() || null, requestId
      });
      notifyDataChanged();
      onSaved(updated, `${TX_LABEL[type]} of ${birr(Math.abs(value!))} recorded for ${detail.employee.fullName} (${monthLabel(detail.month)}).`);
    } catch (err) {
      setReviewing(false);
      setSaving(false);
      setError(err instanceof Error ? err.message : 'Could not record the transaction.');
    }
  };

  if (reviewing) {
    const after = isAdjustment ? Math.max(0, record.payable + value! - record.paid) : record.remaining - value!;
    return (
      <ConfirmDialog
        title="Confirm salary transaction"
        confirmLabel="Confirm & save"
        busy={saving}
        onCancel={() => setReviewing(false)}
        onConfirm={save}
        message={
          <>
            <p><strong>{TX_LABEL[type]}</strong> · {birr(value!)} for <strong>{detail.employee.fullName}</strong> ({detail.employee.employeeCode})</p>
            <p className="text-xs text-[var(--text-muted)]">Month: {monthLabel(detail.month)} · Date: {dateLabel(txDate)}{!isAdjustment ? ` · ${method === 'cash' ? 'Cash' : accounts.find((a) => a.provider === method)?.name ?? method}` : ''}</p>
            {description.trim() && <p className="text-xs text-[var(--text-muted)]">“{description.trim()}”</p>}
            <p className="text-xs">Remaining for this month after saving: <strong>{birr(after)}</strong></p>
          </>
        }
      />
    );
  }

  return (
    <Dialog title="Record payment / withdrawal" subtitle={`${detail.employee.fullName} · ${monthLabel(detail.month)} · ${birr(record.remaining)} remaining`} onClose={onClose} labelledBy="record-salary-title">
      <form onSubmit={review} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelClass} htmlFor="rt-type">Transaction type</label>
            <select
              id="rt-type"
              className={inputClass}
              value={type}
              onChange={(e) => {
                const t = e.target.value as SalaryTxType;
                setType(t);
                setAmount(t === 'adjustment' ? '' : String(record.remaining || ''));
              }}
            >
              {(Object.keys(TX_LABEL) as SalaryTxType[]).map((t) => <option key={t} value={t}>{TX_LABEL[t]}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="rt-amount">{isAdjustment ? 'Amount (+ bonus, − deduction)' : 'Amount (Birr)'}</label>
            <input id="rt-amount" type="number" inputMode="decimal" className={`${inputClass} font-mono`} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <label className={labelClass} htmlFor="rt-date">Transaction date</label>
            <input id="rt-date" type="date" max={today || undefined} className={`${inputClass} [color-scheme:light] dark:[color-scheme:dark]`} value={txDate} onChange={(e) => setDate(e.target.value)} />
          </div>
          {!isAdjustment && (
            <div>
              <label className={labelClass} htmlFor="rt-method">Payment method</label>
              <select id="rt-method" className={inputClass} value={method} onChange={(e) => setMethod(e.target.value)}>
                <option value="cash">Cash</option>
                {accounts.map((a) => <option key={a.provider} value={a.provider}>{a.name}</option>)}
              </select>
            </div>
          )}
        </div>
        <div>
          <label className={labelClass} htmlFor="rt-desc">{isAdjustment ? 'Reason * (required for adjustments)' : 'Description / notes'}</label>
          <textarea id="rt-desc" rows={2} maxLength={1000} className={`${inputClass} resize-y`} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <p className="text-[11px] text-[var(--text-muted)]">
          {isAdjustment
            ? 'An adjustment changes what is owed for this month (e.g. a bonus or a deduction). It is not a payment.'
            : 'Advances, payments and withdrawals are money paid to the employee and count once towards “paid”.'}
        </p>
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={plainButton}>Cancel</button>
          <button type="submit" className={goldButton}>Review</button>
        </div>
      </form>
    </Dialog>
  );
}

/** One employee's salary for one month: figures, other unpaid months, transactions, record button. */
export default function SalaryMonthDetail({
  employeeId, initialMonth, onChanged, onNotice
}: { employeeId: number; initialMonth: string; onChanged?: () => void; onNotice?: (m: string) => void }) {
  const [month, setMonth] = useState(initialMonth);
  const [detail, setDetail] = useState<EmployeeSalaryMonth | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [recording, setRecording] = useState(false);
  const { today } = useServerDate();

  const fetchDetail = useCallback(
    () =>
      employeesApi
        .salaryMonth(employeeId, month)
        .then((d) => {
          setDetail(d);
          setError('');
        })
        .catch((err) => setError(err instanceof Error ? err.message : 'Could not load the salary.'))
        .finally(() => setLoading(false)),
    [employeeId, month]
  );
  useEffect(() => {
    void fetchDetail();
  }, [fetchDetail]);

  const go = (m: string) => {
    setLoading(true);
    setMonth(m);
  };
  const r = detail?.record;

  // Check if the salary month is in the future
  const isFutureMonth = today ? month > today.substring(0, 7) : false;
  
  // Check if the month is before employee's start date
  const employeeStartMonth = detail?.employee.startDate.substring(0, 7);
  const isBeforeStartDate = employeeStartMonth ? month <= employeeStartMonth : false;
  const isPreviousDisabled = employeeStartMonth ? shiftMonth(month, -1) < employeeStartMonth : false;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <button 
          type="button" 
          onClick={() => go(shiftMonth(month, -1))} 
          disabled={isPreviousDisabled}
          aria-label="Previous month" 
          className={`${plainButton} disabled:opacity-30 disabled:cursor-not-allowed`}
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className="text-center">
          <div className="font-serif text-lg font-bold">{monthLabel(month)}</div>
          {detail && <div className="text-[11px] text-[var(--text-muted)]">{detail.employee.fullName} · {detail.employee.employeeCode} · {detail.employee.roleLabel}</div>}
          {detail && isBeforeStartDate && (
            <div className="text-[10px] text-amber-600 dark:text-amber-400 mt-1">
              Employee started in {monthLabel(detail.employee.startDate.substring(0, 7))}
            </div>
          )}
        </div>
        <button type="button" onClick={() => go(shiftMonth(month, 1))} aria-label="Next month" className={plainButton}><ChevronRight className="w-4 h-4" /></button>
      </div>

      <ErrorBox message={error} />
      {loading && !detail ? (
        <Spinner />
      ) : detail && (
        <div className={`space-y-4 transition-opacity ${loading ? 'opacity-50' : ''}`}>
          {!r ? (
            <p className="p-4 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] text-xs text-[var(--text-muted)] text-center">
              No salary record for {monthLabel(month)} (before the start date, while not active, or too far ahead).
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  ['Monthly salary', birr(r.baseSalary)],
                  ['Adjustments', r.adjustments ? `${r.adjustments > 0 ? '+' : '−'}${birr(Math.abs(r.adjustments))}` : '—'],
                  ['Total paid', birr(r.paid)],
                  ['Remaining', birr(r.remaining)]
                ].map(([label, value]) => (
                  <div key={label} className="p-3 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)]">
                    <div className="text-[10px] text-[var(--text-muted)]">{label}</div>
                    <div className="font-bold tabular-nums text-sm">{value}</div>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-2">
                  <SalaryStatusPill status={r.status} />
                  <span className="text-[var(--text-muted)]">Payable {birr(r.payable)} · of which withdrawn (advances + withdrawals) {birr(r.withdrawn)}</span>
                </span>
                {/* Disable payment for future months - only current and past months allowed */}
                {isFutureMonth ? (
                  <span className="px-3 py-2 text-xs text-[var(--text-muted)] bg-[var(--card-subtle)] border border-[var(--border)] rounded-xl">
                    Cannot record payments for future months
                  </span>
                ) : (
                  <button type="button" onClick={() => setRecording(true)} className={goldButton}>
                    <Plus className="w-3.5 h-3.5" /> Record payment / withdrawal
                  </button>
                )}
              </div>
            </>
          )}

          {detail.outstandingMonths.length > 0 && (
            <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/5 space-y-1.5">
              <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                Still owed across all months: {birr(detail.totalOutstanding)}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {detail.outstandingMonths.map((m) => (
                  <button
                    key={m.month}
                    type="button"
                    onClick={() => go(m.month)}
                    aria-current={m.month === month}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${m.month === month ? 'bg-[var(--gold)] text-black border-[var(--gold)]' : 'border-amber-500/40 text-[var(--text)] hover:bg-amber-500/10'}`}
                  >
                    {monthLabel(m.month)} · {birr(m.remaining)}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-[var(--text-muted)]">Each month keeps its own balance; pick a month to pay it.</p>
            </div>
          )}

          <div className="rounded-xl border border-[var(--border)] overflow-hidden">
            <div className="px-3 py-2 bg-[var(--card-subtle)] text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
              <Receipt className="w-3.5 h-3.5" /> Transaction history · {monthLabel(month)}
            </div>
            {detail.transactions.length === 0 ? (
              <p className="p-4 text-xs text-[var(--text-muted)] text-center">No transactions for this month yet.</p>
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {detail.transactions.map((t) => (
                  <li key={t.id} className="px-3 py-2.5 flex flex-wrap items-start justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold">{TX_LABEL[t.type]}</div>
                      <div className="text-[var(--text-muted)]">
                        {dateLabel(t.date)}
                        {t.method ? ` · ${t.method === 'cash' ? 'Cash' : t.method.toUpperCase()}` : ''}
                        {t.recordedBy ? ` · recorded by ${t.recordedBy}` : ''}
                      </div>
                      {t.description && <div className="text-[var(--text-muted)] italic">“{t.description}”</div>}
                      <div className="text-[10px] font-mono text-[var(--text-muted)]">ID {t.id.slice(0, 8)} · {dateLabel(t.recordedAt, true)}</div>
                    </div>
                    <div className={`font-bold tabular-nums ${t.type === 'adjustment' ? (t.amount < 0 ? 'text-red-600 dark:text-red-400' : 'text-sky-700 dark:text-sky-300') : ''}`}>
                      {t.type === 'adjustment' ? (t.amount > 0 ? '+' : '−') : ''}
                      {birr(Math.abs(t.amount))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {recording && detail?.record && (
        <RecordTransactionDialog
          detail={detail}
          onClose={() => setRecording(false)}
          onSaved={(d, message) => {
            setDetail(d);
            setRecording(false);
            onNotice?.(message);
            onChanged?.();
          }}
        />
      )}
    </div>
  );
}
