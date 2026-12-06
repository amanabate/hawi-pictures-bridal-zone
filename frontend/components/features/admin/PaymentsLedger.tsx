import React, { useCallback, useEffect, useState } from 'react';
import {
  Search, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, CircleDashed, CheckCircle2, Info, Plus, X, FilterX, Inbox, PartyPopper, FileDown
} from 'lucide-react';
import { apiRequestRaw } from '@/lib/api-client';
import { recordBookingPayment } from '@/lib/storage';
import { usePaymentMethods } from '@/lib/studio-contact';
import { PAYMENT_PROVIDERS, PaymentProvider } from '@/data/packages';
import { exportTableToPDF } from '@/lib/pdf-export';

/**
 * Finance → Pending Payments / Completed Payments. Every number comes from
 * GET /api/admin/finance/payments, which classifies bookings from their real
 * payment records (received < price → pending, received ≥ price → completed).
 */

export type LedgerTab = 'pending' | 'completed';

interface Transaction {
  id: string;
  kind: 'deposit' | 'balance' | 'refund';
  amount: number;
  method: string;
  reference: string;
  status: 'submitted' | 'verified' | 'rejected';
  at: string | null;
}
interface LedgerRow {
  bookingId: string;
  bookingCode: string;
  customerName: string;
  phone: string;
  telegramUsername: string | null;
  packageName: string;
  eventDate: string;
  bookingStatus: 'pending' | 'confirmed' | 'completed';
  total: number;
  deposited: number;
  received: number;
  remaining: number;
  overpaid: number;
  awaitingVerification: number;
  state: 'unpaid' | 'partial' | 'paid' | 'overpaid';
  lastPaymentAt: string | null;
  paidInFullAt: string | null;
  transactions: Transaction[];
}
interface LedgerResponse {
  data: LedgerRow[];
  meta: { tab: LedgerTab; page: number; perPage: number; total: number; lastPage: number };
  counts: { pending: number; completed: number };
}

const birr = (n: number) => `${Math.round(n).toLocaleString('en-US')} Birr`;
const fmtDate = (iso: string | null, withTime = false) =>
  iso
    ? new Date(iso).toLocaleString('en-US', {
        day: 'numeric', month: 'short', year: 'numeric',
        ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}),
        timeZone: 'Africa/Addis_Ababa'
      })
    : '—';
const fmtEventDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function methodName(code: string): string {
  if (code === 'cash') return 'Cash';
  return PAYMENT_PROVIDERS[code as PaymentProvider]?.name ?? code.toUpperCase();
}

const STATE_PILL: Record<LedgerRow['state'], { label: string; className: string; Icon: React.ElementType }> = {
  unpaid: { label: 'Unpaid', className: 'bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/30', Icon: CircleAlert },
  partial: { label: 'Partially paid', className: 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30', Icon: CircleDashed },
  paid: { label: 'Paid in full', className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30', Icon: CheckCircle2 },
  overpaid: { label: 'Overpaid', className: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30', Icon: Info }
};

function StatePill({ state }: { state: LedgerRow['state'] }) {
  const { label, className, Icon } = STATE_PILL[state];
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold whitespace-nowrap ${className}`}>
      <Icon className="w-3 h-3" /> {label}
    </span>
  );
}

const BOOKING_STATUS_LABEL: Record<LedgerRow['bookingStatus'], string> = {
  pending: 'Awaiting confirmation',
  confirmed: 'Confirmed',
  completed: 'Event completed'
};

const inputClass =
  'w-full px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-xs text-[var(--text)] placeholder-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)]';

interface Filters {
  search: string;
  state: string;
  bookingStatus: string;
  method: string;
  from: string;
  to: string;
}
const EMPTY_FILTERS: Filters = { search: '', state: '', bookingStatus: '', method: '', from: '', to: '' };

/** Record-payment dialog for one pending row. */
function RecordPaymentDialog({ row, onClose, onSaved }: { row: LedgerRow; onClose: () => void; onSaved: (movedToCompleted: boolean, amount: number) => void }) {
  const accounts = usePaymentMethods();
  const [amount, setAmount] = useState(String(row.remaining || ''));
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const value = Number(amount);
  const over = Number.isFinite(value) && value > row.remaining ? value - row.remaining : 0;

  const save = async () => {
    if (!Number.isFinite(value) || value <= 0) return setError('Enter an amount greater than 0.');
    setSaving(true);
    setError('');
    try {
      const updated = await recordBookingPayment(row.bookingId, { amount: value, method, referenceNumber: reference.trim() || undefined });
      onSaved((updated.amountReceived ?? 0) >= row.total, value);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record the payment.');
      setSaving(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="record-payment-title" className="fixed inset-0 z-50 bg-[var(--overlay-bg)] backdrop-blur-sm overflow-y-auto" onClick={onClose}>
      <div className="flex min-h-full items-center justify-center p-3">
        <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-[var(--surface)] text-[var(--text)] rounded-3xl border border-[var(--border)] shadow-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 id="record-payment-title" className="font-serif text-lg font-bold">Record payment</h3>
              <p className="text-xs text-[var(--text-muted)] truncate">{row.customerName} · {row.bookingCode}</p>
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)]">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            {[['Total', row.total], ['Received', row.received], ['Remaining', row.remaining]].map(([label, v]) => (
              <div key={label as string} className="p-2 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)]">
                <div className="text-[10px] text-[var(--text-muted)]">{label}</div>
                <div className="font-bold tabular-nums">{birr(v as number)}</div>
              </div>
            ))}
          </div>
          <label className="block text-[11px] font-semibold text-[var(--text-muted)]">
            Amount received (Birr)
            <input type="number" min={1} inputMode="numeric" aria-label="Amount received" className={`${inputClass} mt-1 font-mono text-sm`} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-[11px] font-semibold text-[var(--text-muted)]">
              Paid by
              <select aria-label="Paid by" className={`${inputClass} mt-1`} value={method} onChange={(e) => setMethod(e.target.value)}>
                <option value="cash">Cash (in studio)</option>
                {accounts.map((a) => (
                  <option key={a.provider} value={a.provider}>{a.name}</option>
                ))}
              </select>
            </label>
            <label className="block text-[11px] font-semibold text-[var(--text-muted)]">
              Reference (optional)
              <input aria-label="Reference" maxLength={128} className={`${inputClass} mt-1 font-mono`} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. FT24…" />
            </label>
          </div>
          {over > 0 && (
            <p className="text-[11px] text-sky-700 dark:text-sky-300 flex items-start gap-1.5">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" /> This is {birr(over)} more than the remaining balance; the booking will show as overpaid.
            </p>
          )}
          {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-semibold border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]">
              Cancel
            </button>
            <button type="button" onClick={save} disabled={saving} className="px-4 py-2 rounded-xl text-xs font-bold text-black bg-gradient-to-r from-[#D4AF37] to-[#AA771C] hover:opacity-90 disabled:opacity-50">
              {saving ? 'Saving…' : 'Save payment'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Transactions({ row }: { row: LedgerRow }) {
  if (row.transactions.length === 0) return <p className="text-xs text-[var(--text-muted)] p-3">No payments recorded yet.</p>;
  return (
    <ul className="divide-y divide-[var(--border)] text-xs">
      {row.transactions.map((t) => (
        <li key={t.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2">
          <span className="min-w-0">
            <span className="font-semibold text-[var(--text)] capitalize">{t.kind}</span>
            <span className="text-[var(--text-muted)]"> · {methodName(t.method)} · {fmtDate(t.at, true)}</span>
            <span className="block font-mono text-[10px] text-[var(--text-muted)] truncate">Ref: {t.reference}</span>
          </span>
          <span className="flex items-center gap-2 shrink-0">
            {t.status !== 'verified' && (
              <span className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--text-muted)]">
                {t.status === 'submitted' ? 'awaiting check' : 'rejected'}
              </span>
            )}
            <span className={`font-bold tabular-nums ${t.status === 'verified' ? 'text-[var(--text)]' : 'text-[var(--text-muted)] line-through'}`}>
              {t.kind === 'refund' ? '−' : ''}
              {birr(t.amount)}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function PaymentsLedger({ tab, canRecord, onChanged }: { tab: LedgerTab; canRecord: boolean; onChanged: () => void }) {
  const accounts = usePaymentMethods();
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [searchInput, setSearchInput] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(10);
  const [result, setResult] = useState<LedgerResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [recording, setRecording] = useState<LedgerRow | null>(null);
  const [notice, setNotice] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  // debounce typing in the search box
  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((f) => (f.search === searchInput.trim() ? f : { ...f, search: searchInput.trim() }));
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchPage = useCallback(() => {
    const params = new URLSearchParams({ tab, page: String(page), perPage: String(perPage) });
    Object.entries(filters).forEach(([k, v]) => v && params.set(k, v));
    // full envelope: { data, meta, counts }
    return apiRequestRaw<LedgerResponse>(`/api/admin/finance/payments?${params}`)
      .then((r) => {
        setResult(r);
        setError('');
        if (r.meta.page !== page) setPage(r.meta.page);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Could not load payments.'))
      .finally(() => setLoading(false));
  }, [tab, page, perPage, filters]);

  useEffect(() => {
    void fetchPage();
  }, [fetchPage, reloadKey]);

  const setFilter = (key: keyof Filters, value: string) => {
    setLoading(true);
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  };
  const hasFilters = Object.values(filters).some(Boolean) || searchInput !== '';
  const clearFilters = () => {
    setLoading(true);
    setSearchInput('');
    setFilters(EMPTY_FILTERS);
    setPage(1);
  };

  const rows = result?.data ?? [];
  const meta = result?.meta;
  const first = meta && meta.total > 0 ? (meta.page - 1) * meta.perPage + 1 : 0;
  const last = meta ? Math.min(meta.page * meta.perPage, meta.total) : 0;

  const exportPdf = () => {
    if (!rows.length) return;
    
    const columns = tab === 'pending' 
      ? [
          { header: 'Booking Code', key: 'bookingCode' },
          { header: 'Customer', key: 'customerName' },
          { header: 'Phone', key: 'phone' },
          { header: 'Package', key: 'packageName' },
          { header: 'Event Date', key: 'eventDate' },
          { header: 'Total', key: 'total' },
          { header: 'Received', key: 'received' },
          { header: 'Remaining', key: 'remaining' },
          { header: 'Status', key: 'state' }
        ]
      : [
          { header: 'Booking Code', key: 'bookingCode' },
          { header: 'Customer', key: 'customerName' },
          { header: 'Phone', key: 'phone' },
          { header: 'Package', key: 'packageName' },
          { header: 'Event Date', key: 'eventDate' },
          { header: 'Total', key: 'total' },
          { header: 'Received', key: 'received' },
          { header: 'Paid In Full', key: 'paidInFullAt' },
          { header: 'Status', key: 'state' }
        ];
    
    const pdfData = rows.map(row => ({
      bookingCode: row.bookingCode,
      customerName: row.customerName,
      phone: row.phone,
      packageName: row.packageName,
      eventDate: fmtEventDate(row.eventDate),
      total: birr(row.total),
      received: birr(row.received),
      remaining: birr(row.remaining),
      paidInFullAt: fmtDate(row.paidInFullAt),
      state: STATE_PILL[row.state].label
    }));
    
    exportTableToPDF({
      title: tab === 'pending' ? 'Pending Payments' : 'Completed Payments',
      subtitle: `${rows.length} ${rows.length === 1 ? 'booking' : 'bookings'}`,
      columns,
      data: pdfData,
      filename: `hawi_payments_${tab}_${new Date().toISOString().slice(0, 10)}.pdf`,
      orientation: 'landscape',
      footerText: 'Finance · Payments Ledger'
    });
  };

  const actions = (row: LedgerRow) => (
    <div className="flex items-center justify-end gap-1.5">
      {tab === 'pending' && canRecord && row.bookingStatus !== 'pending' && (
        <button
          type="button"
          onClick={() => setRecording(row)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-black bg-gradient-to-r from-[#D4AF37] to-[#AA771C] hover:opacity-90 whitespace-nowrap"
        >
          <Plus className="w-3 h-3" /> Record payment
        </button>
      )}
      {tab === 'pending' && row.bookingStatus === 'pending' && (
        <span className="text-[10px] text-[var(--text-muted)] text-right leading-tight" title="Confirm the booking in Bookings first; its submitted deposit then counts as received.">
          Confirm booking
          <br />
          to record payments
        </span>
      )}
      <button
        type="button"
        onClick={() => setExpanded((id) => (id === row.bookingId ? null : row.bookingId))}
        aria-expanded={expanded === row.bookingId}
        aria-label={`${expanded === row.bookingId ? 'Hide' : 'Show'} payment history for ${row.customerName}`}
        className="p-1.5 rounded-lg border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
      >
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${expanded === row.bookingId ? 'rotate-180' : ''}`} />
      </button>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Search & filters */}
      <div className="p-4 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="search"
            aria-label="Search payments"
            className={`${inputClass} pl-9 py-2.5`}
            placeholder="Search by customer, booking code, phone, Telegram or package…"
            value={searchInput}
            onChange={(e) => {
              setLoading(true);
              setSearchInput(e.target.value);
            }}
          />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
          <select aria-label="Payment state" className={inputClass} value={filters.state} onChange={(e) => setFilter('state', e.target.value)}>
            {tab === 'pending' ? (
              <>
                <option value="">Unpaid &amp; partially paid</option>
                <option value="unpaid">Unpaid only</option>
                <option value="partial">Partially paid only</option>
              </>
            ) : (
              <>
                <option value="">Paid in full &amp; overpaid</option>
                <option value="paid">Paid in full only</option>
                <option value="overpaid">Overpaid only</option>
              </>
            )}
          </select>
          <select aria-label="Booking status" className={inputClass} value={filters.bookingStatus} onChange={(e) => setFilter('bookingStatus', e.target.value)}>
            <option value="">All booking statuses</option>
            <option value="pending">Awaiting confirmation</option>
            <option value="confirmed">Confirmed</option>
            <option value="completed">Event completed</option>
          </select>
          <select aria-label="Payment method" className={inputClass} value={filters.method} onChange={(e) => setFilter('method', e.target.value)}>
            <option value="">All payment methods</option>
            <option value="cash">Cash</option>
            {accounts.map((a) => (
              <option key={a.provider} value={a.provider}>{a.name}</option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
            <span className="shrink-0">Event from</span>
            <input type="date" aria-label="Event date from" className={`${inputClass} [color-scheme:light] dark:[color-scheme:dark]`} value={filters.from} onChange={(e) => setFilter('from', e.target.value)} />
          </label>
          <label className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
            <span className="shrink-0">to</span>
            <input type="date" aria-label="Event date to" className={`${inputClass} [color-scheme:light] dark:[color-scheme:dark]`} value={filters.to} onChange={(e) => setFilter('to', e.target.value)} />
          </label>
        </div>
        {hasFilters && (
          <button type="button" onClick={clearFilters} className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--gold-text)] hover:underline">
            <FilterX className="w-3.5 h-3.5" /> Clear search &amp; filters
          </button>
        )}
        <div className="flex justify-end">
          <button 
            type="button" 
            onClick={exportPdf} 
            disabled={!rows.length}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <FileDown className="w-4 h-4" /> Save as PDF
          </button>
        </div>
      </div>

      {notice && (
        <div role="status" className="flex items-center justify-between gap-3 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-800 dark:text-emerald-300">
          <span className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" /> {notice}</span>
          <button type="button" aria-label="Dismiss" onClick={() => setNotice('')}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}
      {error && <div role="alert" className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400">{error}</div>}

      {/* Records */}
      <div className="rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm overflow-hidden" aria-busy={loading}>
        {loading && !result ? (
          <div className="p-4 space-y-3">
            {Array.from({ length: 4 }, (_, i) => <div key={i} className="h-14 rounded-xl bg-[var(--card-subtle)] animate-pulse" />)}
          </div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            {hasFilters ? (
              <>
                <Inbox className="w-8 h-8 mx-auto text-[var(--text-muted)]" />
                <p className="text-sm font-semibold text-[var(--text)]">No records match your search or filters</p>
                <button type="button" onClick={clearFilters} className="text-xs font-semibold text-[var(--gold-text)] hover:underline">Clear search &amp; filters</button>
              </>
            ) : tab === 'pending' ? (
              <>
                <PartyPopper className="w-8 h-8 mx-auto text-[var(--gold)]" />
                <p className="text-sm font-semibold text-[var(--text)]">No outstanding balances</p>
                <p className="text-xs text-[var(--text-muted)]">Every active booking is fully paid.</p>
              </>
            ) : (
              <>
                <Inbox className="w-8 h-8 mx-auto text-[var(--text-muted)]" />
                <p className="text-sm font-semibold text-[var(--text)]">No fully paid bookings yet</p>
                <p className="text-xs text-[var(--text-muted)]">Bookings appear here as soon as their total is paid.</p>
              </>
            )}
          </div>
        ) : (
          <>
            {/* desktop table */}
            <div className={`hidden lg:block overflow-x-auto transition-opacity ${loading ? 'opacity-60' : ''}`}>
              <table className="w-full text-xs">
                <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] text-[10px] uppercase tracking-wider">
                  <tr>
                    <th className="text-left font-semibold px-4 py-3">Customer</th>
                    <th className="text-left font-semibold px-3 py-3">Booking</th>
                    <th className="text-right font-semibold px-3 py-3">Total</th>
                    <th className="text-right font-semibold px-3 py-3">Deposited</th>
                    {tab === 'pending' ? (
                      <>
                        <th className="text-right font-semibold px-3 py-3">Received</th>
                        <th className="text-right font-semibold px-3 py-3">Remaining</th>
                      </>
                    ) : (
                      <>
                        <th className="text-right font-semibold px-3 py-3">Received</th>
                        <th className="text-left font-semibold px-3 py-3">Paid in full on</th>
                      </>
                    )}
                    <th className="text-left font-semibold px-3 py-3">Status</th>
                    <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <React.Fragment key={row.bookingId}>
                      <tr className="border-t border-[var(--border)] align-top">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[var(--text)]">{row.customerName}</div>
                          <div className="text-[var(--text-muted)] font-mono">{row.phone}</div>
                          {row.telegramUsername && <div className="text-sky-600 dark:text-sky-400 font-mono">@{row.telegramUsername}</div>}
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-mono font-semibold text-[var(--gold-text)]">{row.bookingCode}</div>
                          <div className="text-[var(--text)]">{row.packageName}</div>
                          <div className="text-[var(--text-muted)]">Event {fmtEventDate(row.eventDate)} · {BOOKING_STATUS_LABEL[row.bookingStatus]}</div>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums text-[var(--text)]">{birr(row.total)}</td>
                        <td className="px-3 py-3 text-right tabular-nums text-[var(--text)]">{birr(row.deposited)}</td>
                        <td className="px-3 py-3 text-right tabular-nums text-[var(--text)]">
                          {birr(row.received)}
                          {row.awaitingVerification > 0 && <div className="text-[10px] text-amber-700 dark:text-amber-400">+{birr(row.awaitingVerification)} awaiting check</div>}
                        </td>
                        {tab === 'pending' ? (
                          <td className="px-3 py-3 text-right tabular-nums font-bold text-[var(--text)]">{birr(row.remaining)}</td>
                        ) : (
                          <td className="px-3 py-3 text-[var(--text)]">
                            {fmtDate(row.paidInFullAt ?? row.lastPaymentAt)}
                            {row.overpaid > 0 && <div className="text-[10px] text-sky-700 dark:text-sky-300">Overpaid by {birr(row.overpaid)}</div>}
                          </td>
                        )}
                        <td className="px-3 py-3"><StatePill state={row.state} /></td>
                        <td className="px-4 py-3">{actions(row)}</td>
                      </tr>
                      {expanded === row.bookingId && (
                        <tr className="bg-[var(--card-subtle)]">
                          <td colSpan={8} className="px-4 py-2">
                            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] px-3 pt-1">Payment history</div>
                            <Transactions row={row} />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>

            {/* phone & tablet cards */}
            <ul className={`lg:hidden divide-y divide-[var(--border)] transition-opacity ${loading ? 'opacity-60' : ''}`}>
              {rows.map((row) => (
                <li key={row.bookingId} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-[var(--text)] truncate">{row.customerName}</div>
                      <div className="text-[11px] text-[var(--text-muted)] font-mono">{row.phone}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        <span className="font-mono text-[var(--gold-text)]">{row.bookingCode}</span> · {row.packageName}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">Event {fmtEventDate(row.eventDate)} · {BOOKING_STATUS_LABEL[row.bookingStatus]}</div>
                    </div>
                    <StatePill state={row.state} />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                    {[
                      ['Total', birr(row.total)],
                      ['Deposited', birr(row.deposited)],
                      ['Received', birr(row.received)],
                      tab === 'pending' ? ['Remaining', birr(row.remaining)] : ['Paid in full on', fmtDate(row.paidInFullAt ?? row.lastPaymentAt)]
                    ].map(([label, value]) => (
                      <div key={label} className="p-2 rounded-lg bg-[var(--card-subtle)] border border-[var(--border)]">
                        <div className="text-[10px] text-[var(--text-muted)]">{label}</div>
                        <div className="font-bold text-[var(--text)] tabular-nums">{value}</div>
                      </div>
                    ))}
                  </div>
                  {row.awaitingVerification > 0 && <p className="text-[11px] text-amber-700 dark:text-amber-400">+{birr(row.awaitingVerification)} submitted, awaiting check</p>}
                  {row.overpaid > 0 && <p className="text-[11px] text-sky-700 dark:text-sky-300">Overpaid by {birr(row.overpaid)}</p>}
                  {actions(row)}
                  {expanded === row.bookingId && (
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--card-subtle)]">
                      <Transactions row={row} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}

        {/* Pagination */}
        {meta && meta.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-[var(--border)] text-xs text-[var(--text-muted)]">
            <span>
              Showing <span className="font-semibold text-[var(--text)]">{first}–{last}</span> of <span className="font-semibold text-[var(--text)]">{meta.total}</span>
            </span>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5">
                Rows
                <select
                  aria-label="Rows per page"
                  className="px-2 py-1 rounded-lg bg-[var(--input-bg)] border border-[var(--border)] text-[var(--text)]"
                  value={perPage}
                  onChange={(e) => {
                    setLoading(true);
                    setPerPage(Number(e.target.value));
                    setPage(1);
                  }}
                >
                  {[10, 25, 50].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <button
                type="button"
                aria-label="Previous page"
                disabled={meta.page <= 1}
                onClick={() => {
                  setLoading(true);
                  setPage((p) => p - 1);
                }}
                className="p-1.5 rounded-lg border border-[var(--border)] text-[var(--text)] disabled:opacity-30"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="tabular-nums">Page {meta.page} of {meta.lastPage}</span>
              <button
                type="button"
                aria-label="Next page"
                disabled={meta.page >= meta.lastPage}
                onClick={() => {
                  setLoading(true);
                  setPage((p) => p + 1);
                }}
                className="p-1.5 rounded-lg border border-[var(--border)] text-[var(--text)] disabled:opacity-30"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {recording && (
        <RecordPaymentDialog
          row={recording}
          onClose={() => setRecording(null)}
          onSaved={(moved, amount) => {
            setNotice(
              moved
                ? `${birr(amount)} recorded for ${recording.customerName}. The booking is now fully paid and has moved to Completed Payments.`
                : `${birr(amount)} recorded for ${recording.customerName}.`
            );
            setRecording(null);
            setLoading(true);
            setReloadKey((k) => k + 1);
            onChanged();
          }}
        />
      )}
    </div>
  );
}
