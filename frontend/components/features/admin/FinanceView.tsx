import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TrendingUp, TrendingDown, Minus, Hourglass, Wallet, Table2, BarChart3, RefreshCw, LayoutDashboard, Clock3, CheckCircle2, CreditCard, Plus, Trash2, ArrowUp, ArrowDown, Save, Lock, AlertCircle, CheckCircle2 as Check, Landmark, Smartphone } from 'lucide-react';
import PaymentsLedger, { LedgerTab } from './PaymentsLedger';
import { apiRequest, apiRequestRaw, DATA_CHANGED_EVENT } from '@/lib/api-client';
import { PAYMENT_PROVIDERS, PaymentProvider } from '@/data/packages';
import { useStudioContact, saveStudioContact, StudioContact } from '@/lib/studio-contact';
import { notifyDataChanged } from '@/lib/api-client';
import { useAdminAuth } from '@/lib/admin-auth-context';

/**
 * Finance: revenue the studio actually received (verified deposit and balance
 * payments, minus refunds), by the day they were verified in Addis Ababa time.
 */

interface Period {
  from: string;
  total: number;
  count: number;
  previous: number;
}
interface Bucket {
  key: string;
  start: string;
  total: number;
}
interface FinanceData {
  periods: { today: Period; week: Period; month: Period; year: Period };
  series: { daily: Bucket[]; weekly: Bucket[]; monthly: Bucket[]; yearly: Bucket[] };
  byMethod: { month: Array<{ method: string; total: number }>; year: Array<{ method: string; total: number }> };
  awaitingVerification: { total: number; count: number };
  toCollect: { total: number; count: number };
  /** Money spent (e.g. stock purchases), kept apart from revenue. */
  expenses?: {
    month: { total: number; byCategory: Array<{ category: string; label: string; total: number; count: number }> };
    year: { total: number; byCategory: Array<{ category: string; label: string; total: number; count: number }> };
  };
  /** Inventory value (an asset) and stock used up this month (not an expense: it was paid when bought). */
  stock?: { inventoryValue: number; consumptionMonth: { value: number; count: number } };
}

type Range = 'daily' | 'weekly' | 'monthly' | 'yearly';

const RANGE_LABELS: Record<Range, string> = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' };
const RANGE_SUBTITLES: Record<Range, string> = {
  daily: 'Last 30 days',
  weekly: 'Last 12 weeks (Monday–Sunday)',
  monthly: 'Last 12 months',
  yearly: 'Last 5 years'
};

// Single series: one validated bar color per mode (≥3:1 against the card in light and dark).
const BAR_CLASS = 'fill-[#A88232] dark:fill-[#B8901F]';
const BAR_SWATCH = 'bg-[#A88232] dark:bg-[#B8901F]';

const birr = (n: number) => `${Math.round(n).toLocaleString('en-US')} Birr`;

function compact(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${+(n / 1000).toFixed(0)}K`;
  if (n >= 1000) return `${+(n / 1000).toFixed(1)}K`;
  return String(Math.round(n));
}

function niceStep(max: number, ticks = 4): number {
  if (max <= 0) return 1;
  const raw = max / ticks;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const m = raw / pow;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * pow;
}

const dateFmt = (iso: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });

function bucketLabel(range: Range, b: Bucket, long = false): string {
  switch (range) {
    case 'daily':
      return dateFmt(b.start, long ? { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric' });
    case 'weekly': {
      if (!long) return dateFmt(b.start, { month: 'short', day: 'numeric' });
      const end = new Date(`${b.start}T12:00:00Z`);
      end.setUTCDate(end.getUTCDate() + 6);
      return `${dateFmt(b.start, { month: 'short', day: 'numeric' })} – ${dateFmt(end.toISOString().slice(0, 10), { month: 'short', day: 'numeric', year: 'numeric' })}`;
    }
    case 'monthly':
      return dateFmt(`${b.key}-01`, long ? { month: 'long', year: 'numeric' } : { month: 'short' });
    default:
      return b.key;
  }
}

function methodName(code: string): string {
  if (code === 'cash') return 'Cash';
  return PAYMENT_PROVIDERS[code as PaymentProvider]?.name ?? code.toUpperCase();
}

/** Stat tile: label · value · delta vs a named period (green up / red down, with icon + text). */
function StatTile({ label, period, versus }: { label: string; period: Period; versus: string }) {
  const { total, previous, count } = period;
  const change = previous > 0 ? ((total - previous) / previous) * 100 : null;
  const up = total > previous;
  const same = total === previous;
  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm min-w-0">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{label}</div>
      <div className="mt-2 text-xl sm:text-2xl font-bold text-[var(--text)] tabular-nums truncate" title={birr(total)}>
        {birr(total)}
      </div>
      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
        {count} payment{count === 1 ? '' : 's'}
      </div>
      <div
        className={`mt-2 inline-flex items-center gap-1 text-[11px] font-semibold ${
          same ? 'text-[var(--text-muted)]' : up ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
        }`}
      >
        {same ? <Minus className="w-3 h-3" /> : up ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
        <span>
          {same
            ? `Same as ${versus}`
            : change === null
              ? `Up from 0 ${versus}`
              : `${up ? '+' : '−'}${Math.abs(change).toFixed(change !== 0 && Math.abs(change) < 10 ? 1 : 0)}% vs ${versus}`}
        </span>
      </div>
      <div className="text-[10px] text-[var(--text-muted)] mt-0.5">{versus}: {birr(previous)}</div>
    </div>
  );
}

function RevenueChart({ range, buckets }: { range: Range; buckets: Bucket[] }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.floor(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const height = 240;
  const pad = { top: 22, right: 8, bottom: 26, left: 44 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const max = Math.max(0, ...buckets.map((b) => b.total));
  const step = niceStep(max);
  const top = max > 0 ? Math.ceil(max / step) * step : 4 * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const slot = plotW / buckets.length;
  const barW = Math.max(2, Math.min(24, slot - 2)); // ≤24px, 2px surface gap
  const y = (v: number) => pad.top + plotH - (Math.max(0, v) / top) * plotH;
  const peak = max > 0 ? buckets.findIndex((b) => b.total === max) : -1;
  // label density: keep x labels from colliding
  const every = Math.max(1, Math.ceil(buckets.length / Math.max(1, Math.floor(plotW / 54))));

  const barPath = (x: number, top: number, w: number, base: number) => {
    const h = base - top;
    if (h <= 0) return '';
    const r = Math.min(4, w / 2, h);
    return `M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${base}Z`;
  };

  const hovered = hover !== null ? buckets[hover] : null;
  const tipLeft = hover !== null ? Math.min(Math.max(pad.left + slot * hover + slot / 2, 80), width - 80) : 0;

  return (
    <div ref={wrapRef} className="relative w-full">
      <svg width={width} height={height} role="img" aria-label={`Revenue, ${RANGE_SUBTITLES[range].toLowerCase()}`} className="block">
        {/* recessive grid + y ticks */}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} className="stroke-[var(--border)]" strokeWidth={1} />
            <text x={pad.left - 6} y={y(t)} dy="0.32em" textAnchor="end" className="fill-[var(--text-muted)] text-[10px] tabular-nums">
              {compact(t)}
            </text>
          </g>
        ))}
        {buckets.map((b, i) => {
          const x = pad.left + slot * i + (slot - barW) / 2;
          const base = y(0);
          return (
            <g key={b.key}>
              {hover === i && <rect x={pad.left + slot * i} y={pad.top} width={slot} height={plotH} className="fill-[var(--card-subtle)]" />}
              <path d={barPath(x, y(b.total), barW, base)} className={BAR_CLASS} />
              {/* counted from the right so the current period is always labelled */}
              {(buckets.length - 1 - i) % every === 0 && (
                <text x={pad.left + slot * i + slot / 2} y={height - 8} textAnchor="middle" className="fill-[var(--text-muted)] text-[10px]">
                  {bucketLabel(range, b)}
                </text>
              )}
              {i === peak && (
                <text x={x + barW / 2} y={y(b.total) - 6} textAnchor="middle" className="fill-[var(--text)] text-[10px] font-semibold tabular-nums">
                  {compact(b.total)}
                </text>
              )}
              {/* hit target: the whole slot, taller than the bar */}
              <rect
                x={pad.left + slot * i}
                y={pad.top}
                width={slot}
                height={plotH}
                fill="transparent"
                tabIndex={0}
                aria-label={`${bucketLabel(range, b, true)}: ${birr(b.total)}`}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                onTouchStart={() => setHover(i)}
              />
            </g>
          );
        })}
        <line x1={pad.left} x2={width - pad.right} y1={y(0)} y2={y(0)} className="stroke-[var(--text-muted)]" strokeOpacity={0.4} strokeWidth={1} />
      </svg>
      {hovered && (
        <div
          role="tooltip"
          className="pointer-events-none absolute top-0 -translate-x-1/2 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] shadow-lg text-xs whitespace-nowrap"
          style={{ left: tipLeft }}
        >
          <div className="text-[var(--text-muted)]">{bucketLabel(range, hovered, true)}</div>
          <div className="flex items-center gap-1.5 font-bold text-[var(--text)] tabular-nums">
            <span className={`w-2 h-2 rounded-sm ${BAR_SWATCH}`} />
            {birr(hovered.total)}
          </div>
        </div>
      )}
    </div>
  );
}

type FinanceTab = 'overview' | 'accounts' | LedgerTab;

const PROVIDER_CODES = Object.keys(PAYMENT_PROVIDERS) as PaymentProvider[];
const MAX_ACCOUNTS = PROVIDER_CODES.length;

const inputClass =
  'w-full px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-xs sm:text-sm text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)] disabled:opacity-70 disabled:cursor-not-allowed';

/** Deposit accounts tab content */
function AccountSettingsTab() {
  const { user } = useAdminAuth();
  const canEdit = user?.role === 'Studio Owner';
  const saved = useStudioContact();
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
      setStatus({ kind: 'success', message: 'Saved. The website now shows these accounts.' });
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
          <span>Only the Studio Owner can change deposit accounts.</span>
        </div>
      )}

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
            {isSaving ? 'Saving…' : 'Save Accounts'}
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
              {status.kind === 'success' ? <Check className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
              {status.message}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Owner: Overview (business revenue) plus the payment ledgers.
 * customerPaymentsOnly (receptionist "Payments"): only the customer payment ledgers, never the revenue report.
 */
export default function FinanceView({ canRecord = true, customerPaymentsOnly = false }: { canRecord?: boolean; customerPaymentsOnly?: boolean }) {
  const [tab, setTab] = useState<FinanceTab>(customerPaymentsOnly ? 'pending' : 'overview');
  // Badge counts for the two payment tabs (all records, no filters), from the database.
  const [ledgerCounts, setLedgerCounts] = useState<{ pending: number; completed: number } | null>(null);
  const fetchCounts = useCallback(
    () =>
      apiRequestRaw<{ counts: { pending: number; completed: number } }>('/api/admin/finance/payments?perPage=10')
        .then((r) => setLedgerCounts(r.counts))
        .catch(() => setLedgerCounts(null)),
    []
  );
  useEffect(() => {
    void fetchCounts();
    const onChange = () => void fetchCounts();
    window.addEventListener(DATA_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, onChange);
  }, [fetchCounts]);

  const [data, setData] = useState<FinanceData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [range, setRange] = useState<Range>('daily');
  const [asTable, setAsTable] = useState(false);
  const [methodScope, setMethodScope] = useState<'month' | 'year'>('month');

  // State only changes when the request settles (never synchronously inside an effect).
  const fetchFinance = useCallback(
    () =>
      apiRequest<FinanceData>('/api/admin/finance')
        .then((next) => {
          setData(next);
          setError('');
        })
        .catch((err) => setError(err instanceof Error ? err.message : 'Could not load finance figures.'))
        .finally(() => setLoading(false)),
    []
  );
  const load = () => {
    setLoading(true);
    void fetchFinance();
  };

  useEffect(() => {
    if (customerPaymentsOnly) return;
    void fetchFinance();
    // refresh after confirmations, balance payments, deletions…
    const onChange = () => void fetchFinance();
    window.addEventListener(DATA_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, onChange);
  }, [fetchFinance, customerPaymentsOnly]);

  const buckets = useMemo(() => data?.series[range] ?? [], [data, range]);
  const rangeTotal = useMemo(() => buckets.reduce((s, b) => s + b.total, 0), [buckets]);
  const methods = data?.byMethod[methodScope] ?? [];
  const methodTotal = methods.reduce((s, m) => s + Math.max(0, m.total), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b border-[var(--border)]">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[var(--text)]">{customerPaymentsOnly ? 'Payments' : 'Finance'}</h1>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            {customerPaymentsOnly
              ? `Customer payments: booking price, deposit, balance still due and payment history.${canRecord ? '' : ' Recording payments is not enabled for your account.'}`
              : 'Revenue received: verified deposits and balance payments, minus refunds, by the day they were verified (Addis Ababa time).'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (!customerPaymentsOnly) load();
            void fetchCounts();
          }}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-[var(--border)] text-[var(--text)] hover:bg-[var(--card-subtle)] disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {/* Top navigation: Overview · Pending Payments · Completed Payments */}
      <div role="tablist" aria-label="Finance sections" className="flex gap-1 overflow-x-auto border-b border-[var(--border)] -mt-2">
        {([
          { id: 'overview', label: 'Overview', Icon: LayoutDashboard, count: null },
          { id: 'accounts', label: 'Account Settings', Icon: CreditCard, count: null },
          { id: 'pending', label: 'Pending Payments', Icon: Clock3, count: ledgerCounts?.pending ?? null },
          { id: 'completed', label: 'Completed Payments', Icon: CheckCircle2, count: ledgerCounts?.completed ?? null }
        ] as const).filter((t) => !customerPaymentsOnly || t.id !== 'overview').filter((t) => !customerPaymentsOnly || t.id !== 'accounts').map(({ id, label, Icon, count }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`finance-tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`finance-panel-${id}`}
            onClick={() => setTab(id)}
            className={`relative inline-flex items-center gap-2 px-4 py-3 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${
              tab === id ? 'text-[var(--gold-text)]' : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            <Icon className="w-4 h-4" />
            {label}
            {count !== null && (
              <span
                className={`min-w-[1.5rem] px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                  tab === id ? 'bg-[var(--gold)] text-black' : 'bg-[var(--card-subtle)] text-[var(--text-muted)] border border-[var(--border)]'
                }`}
              >
                {count}
              </span>
            )}
            {tab === id && <span className="absolute left-2 right-2 -bottom-px h-0.5 rounded-full bg-[var(--gold)]" />}
          </button>
        ))}
      </div>

      {tab === 'pending' || tab === 'completed' ? (
        <div role="tabpanel" id={`finance-panel-${tab}`} aria-labelledby={`finance-tab-${tab}`}>
          <PaymentsLedger key={tab} tab={tab} canRecord={canRecord} onChanged={() => void fetchCounts()} />
        </div>
      ) : tab === 'accounts' ? (
        <AccountSettingsTab />
      ) : (
      <div role="tabpanel" id="finance-panel-overview" aria-labelledby="finance-tab-overview" className="space-y-6">
      {error && <div role="alert" className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400">{error}</div>}

      {/* KPI row */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        {data ? (
          <>
            <StatTile label="Daily revenue · today" period={data.periods.today} versus="yesterday" />
            <StatTile label="Weekly revenue · this week" period={data.periods.week} versus="last week" />
            <StatTile label="Monthly revenue · this month" period={data.periods.month} versus="last month" />
            <StatTile label="Yearly revenue · this year" period={data.periods.year} versus="last year" />
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <div key={i} className="h-36 rounded-2xl bg-[var(--card-subtle)] animate-pulse" />)
        )}
      </div>

      {/* Revenue chart */}
      <div className="p-4 sm:p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-lg font-bold text-[var(--text)]">Revenue received</h3>
            <p className="text-[11px] text-[var(--text-muted)]">
              {RANGE_SUBTITLES[range]} · total <span className="font-semibold text-[var(--text)] tabular-nums">{birr(rangeTotal)}</span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div role="radiogroup" aria-label="Chart range" className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
              {(Object.keys(RANGE_LABELS) as Range[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={range === r}
                  onClick={() => setRange(r)}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold transition-colors ${
                    range === r ? 'bg-[var(--gold)] text-black' : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {RANGE_LABELS[r]}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setAsTable((v) => !v)}
              aria-pressed={asTable}
              title={asTable ? 'Show as chart' : 'Show as table'}
              className="p-2 rounded-lg border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              {asTable ? <BarChart3 className="w-4 h-4" /> : <Table2 className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {!data ? (
          <div className="h-60 rounded-xl bg-[var(--card-subtle)] animate-pulse" />
        ) : asTable ? (
          <div className="max-h-72 overflow-y-auto rounded-xl border border-[var(--border)]">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-[var(--card-subtle)] text-[var(--text-muted)]">
                <tr>
                  <th className="text-left font-semibold px-3 py-2">Period</th>
                  <th className="text-right font-semibold px-3 py-2">Revenue</th>
                </tr>
              </thead>
              <tbody>
                {[...buckets].reverse().map((b) => (
                  <tr key={b.key} className="border-t border-[var(--border)]">
                    <td className="px-3 py-1.5 text-[var(--text)]">{bucketLabel(range, b, true)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-[var(--text)]">{birr(b.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <>
            <RevenueChart range={range} buckets={buckets} />
            {rangeTotal === 0 && <p className="text-xs text-[var(--text-muted)] text-center">No verified payments in this range yet.</p>}
          </>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* By payment method */}
        <div className="lg:col-span-2 p-4 sm:p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-serif text-lg font-bold text-[var(--text)]">By payment method</h3>
            <div role="radiogroup" aria-label="Period" className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
              {(['month', 'year'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={methodScope === s}
                  onClick={() => setMethodScope(s)}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold ${methodScope === s ? 'bg-[var(--gold)] text-black' : 'text-[var(--text-muted)]'}`}
                >
                  {s === 'month' ? 'This month' : 'This year'}
                </button>
              ))}
            </div>
          </div>
          {methods.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No verified payments yet.</p>
          ) : (
            <ul className="space-y-2.5">
              {methods.map((m) => {
                const share = methodTotal > 0 ? (Math.max(0, m.total) / methodTotal) * 100 : 0;
                return (
                  <li key={m.method} className="space-y-1">
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="text-[var(--text)] font-medium truncate">{methodName(m.method)}</span>
                      <span className="tabular-nums text-[var(--text)] font-semibold shrink-0">
                        {birr(m.total)} <span className="text-[var(--text-muted)] font-normal">· {share.toFixed(0)}%</span>
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--card-subtle)] overflow-hidden">
                      <div className={`h-full rounded-full ${BAR_SWATCH}`} style={{ width: `${share}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Not yet received */}
        <div className="space-y-4">
          <div className="p-4 sm:p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <Hourglass className="w-3.5 h-3.5" /> Awaiting verification
            </div>
            <div className="mt-2 text-xl font-bold text-[var(--text)] tabular-nums">{data ? birr(data.awaitingVerification.total) : '—'}</div>
            <div className="text-[11px] text-[var(--text-muted)]">
              {data ? `${data.awaitingVerification.count} submitted deposit${data.awaitingVerification.count === 1 ? '' : 's'} not yet checked` : ''}
            </div>
          </div>
          <div className="p-4 sm:p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <Wallet className="w-3.5 h-3.5" /> Balance to collect
            </div>
            <div className="mt-2 text-xl font-bold text-[var(--text)] tabular-nums">{data ? birr(data.toCollect.total) : '—'}</div>
            <div className="text-[11px] text-[var(--text-muted)]">
              {data ? `Still owed on ${data.toCollect.count} confirmed booking${data.toCollect.count === 1 ? '' : 's'}` : ''}
            </div>
          </div>
        </div>
      </div>

      {/* Expenses and stock: separate from revenue, and never added to each other */}
      {data?.expenses && data.stock && (
        <section className="p-4 sm:p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm space-y-3">
          <div>
            <h2 className="font-serif text-lg font-bold text-[var(--text)]">Expenses & stock</h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              Stock purchases are expenses (recorded once per purchase). Inventory value is what is still on the shelf, and consumption is stock
              already paid for and used up: neither is a second expense.
            </p>
          </div>
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              ['Expenses this month', birr(data.expenses.month.total), data.expenses.month.byCategory.map((c) => `${c.label}: ${birr(c.total)}`).join(' · ') || 'None recorded'],
              ['Expenses this year', birr(data.expenses.year.total), data.expenses.year.byCategory.map((c) => `${c.label}: ${birr(c.total)}`).join(' · ') || 'None recorded'],
              ['Inventory value', birr(data.stock.inventoryValue), 'Stock on hand at latest cost'],
              ['Stock used this month', birr(data.stock.consumptionMonth.value), `${data.stock.consumptionMonth.count} usage line${data.stock.consumptionMonth.count === 1 ? '' : 's'}, at cost`]
            ].map(([label, value, hint]) => (
              <div key={label} className="p-3 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)]">
                <dt className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{label}</dt>
                <dd className="mt-1 text-lg font-bold text-[var(--text)] tabular-nums">{value}</dd>
                <dd className="text-[11px] text-[var(--text-muted)]">{hint}</dd>
              </div>
            ))}
          </dl>
          <p className="text-[11px] text-[var(--text-muted)]">
            Revenue this month minus expenses this month: <strong className="text-[var(--text)]">{birr(data.periods.month.total - data.expenses.month.total)}</strong> (salaries are managed in My Employees and not included here).
          </p>
        </section>
      )}
      </div>
      )}
    </div>
  );
}
