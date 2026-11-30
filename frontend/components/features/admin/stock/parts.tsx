import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, CircleSlash, Search } from 'lucide-react';
import { MOVEMENT_LABEL, MovementType, Product, STOCK_STATUS_LABEL, StockStatus, stockApi, UsageStatus } from '@/lib/stock';
import { inputClass } from '../employees/ui';

/** Shared pieces of the Stock Management pages. Status is always written out, never colour alone. */

const STOCK_PILL: Record<StockStatus, { cls: string; Icon: React.ElementType }> = {
  in_stock: { cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30', Icon: CheckCircle2 },
  low_stock: { cls: 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30', Icon: AlertTriangle },
  out_of_stock: { cls: 'bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/30', Icon: CircleSlash }
};

export function StockPill({ status }: { status: StockStatus }) {
  const { cls, Icon } = STOCK_PILL[status];
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold whitespace-nowrap ${cls}`}>
      <Icon className="w-3 h-3" aria-hidden="true" /> {STOCK_STATUS_LABEL[status]}
    </span>
  );
}

export function MovementPill({ type }: { type: MovementType }) {
  const inbound = type === 'purchase' || type === 'initial';
  const cls = inbound
    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
    : type === 'adjustment' || type === 'reversal'
      ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30'
      : type === 'usage'
        ? 'bg-[var(--card-subtle)] text-[var(--text)] border-[var(--border)]'
        : 'bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/30';
  return <span className={`inline-flex px-2 py-0.5 rounded-full border text-[10px] font-bold whitespace-nowrap ${cls}`}>{MOVEMENT_LABEL[type]}</span>;
}

export function UsageStatusPill({ status }: { status: UsageStatus }) {
  const cls = {
    pending: 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30',
    approved: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
    rejected: 'bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/30'
  }[status];
  return <span className={`inline-flex px-2 py-0.5 rounded-full border text-[10px] font-bold capitalize ${cls}`}>{status === 'pending' ? 'Waiting approval' : status}</span>;
}

/** Signed quantity change: +12 / −3 (green in, red out, with the sign written). */
export function QtyChange({ value }: { value: number }) {
  const n = Number(value);
  return (
    <span className={`font-mono tabular-nums font-semibold ${n > 0 ? 'text-emerald-700 dark:text-emerald-400' : n < 0 ? 'text-red-600 dark:text-red-400' : ''}`}>
      {n > 0 ? '+' : n < 0 ? '−' : ''}
      {Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 3 })}
    </span>
  );
}

/** Search-as-you-type product picker (active products), so it scales to any number of products. */
export function ProductPicker({ value, onChange, placeholder = 'Search product name or code', id, autoFocus }: {
  value: Product | null;
  onChange: (p: Product | null) => void;
  placeholder?: string;
  id?: string;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Product[]>([]);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const t = window.setTimeout(() => {
      stockApi.products({ search: text.trim(), perPage: 10, status: 'active' }).then((r) => alive && setResults(r.data)).catch(() => alive && setResults([]));
    }, 200);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [text, open]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-xs sm:text-sm">
        <span className="min-w-0 truncate">
          <span className="font-semibold">{value.name}</span> <span className="font-mono text-[var(--text-muted)]">{value.sku}</span>
          <span className="text-[var(--text-muted)]"> · {value.quantity.toLocaleString('en-US')} {value.unit?.abbreviation ?? value.unit?.name} in stock</span>
        </span>
        <button type="button" className="text-[11px] font-semibold text-[var(--gold-text)] shrink-0" onClick={() => onChange(null)}>Change</button>
      </div>
    );
  }

  return (
    <div className="relative" ref={box}>
      <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
      <input
        id={id}
        autoFocus={autoFocus}
        className={`${inputClass} pl-9`}
        placeholder={placeholder}
        value={text}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
        }}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
      />
      {open && (
        <ul role="listbox" className="absolute z-20 mt-1 w-full max-h-64 overflow-y-auto rounded-xl bg-[var(--surface)] border border-[var(--border)] shadow-xl">
          {results.length === 0 ? (
            <li className="px-3 py-2 text-xs text-[var(--text-muted)]">No active product matches.</li>
          ) : (
            results.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  className="w-full text-left px-3 py-2 text-xs hover:bg-[var(--card-subtle)] flex justify-between gap-2"
                  onClick={() => {
                    onChange(p);
                    setOpen(false);
                    setText('');
                  }}
                >
                  <span className="min-w-0 truncate"><span className="font-semibold">{p.name}</span> <span className="font-mono text-[var(--text-muted)]">{p.sku}</span></span>
                  <span className="text-[var(--text-muted)] shrink-0">{p.quantity.toLocaleString('en-US')} {p.unit?.abbreviation ?? p.unit?.name}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
