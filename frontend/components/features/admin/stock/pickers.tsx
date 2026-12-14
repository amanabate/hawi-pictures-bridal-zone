import React, { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { BookingOption, CustomerOption, stockApi } from '@/lib/stock';
import { inputClass } from '../employees/ui';

/**
 * Pick existing records only (customers and bookings are chosen by ID, never typed in).
 */
function useLookup<T>(open: boolean, text: string, load: (q: string) => Promise<T[]>, deps: unknown[] = []) {
  const [results, setResults] = useState<T[]>([]);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const t = window.setTimeout(() => {
      load(text.trim()).then((r) => alive && setResults(r)).catch(() => alive && setResults([]));
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, text, ...deps]);
  return results;
}

function Chosen({ children, onClear }: { children: React.ReactNode; onClear: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-xs">
      <span className="truncate">{children}</span>
      <button type="button" className="text-[11px] font-semibold text-[var(--gold-text)] shrink-0" onClick={onClear}>Change</button>
    </div>
  );
}

function Lookup<T>({ placeholder, label, results, render, onPick, empty, text, setText, open, setOpen, id }: {
  placeholder: string; label: string; results: T[]; render: (r: T) => React.ReactNode; onPick: (r: T) => void; empty: string;
  text: string; setText: (t: string) => void; open: boolean; setOpen: (o: boolean) => void; id?: string;
}) {
  return (
    <div className="relative">
      <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
      <input
        id={id}
        className={`${inputClass} pl-9`}
        placeholder={placeholder}
        value={text}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { setText(e.target.value); setOpen(true); }}
        role="combobox"
        aria-expanded={open}
        aria-label={label}
      />
      {open && (
        <ul role="listbox" className="absolute z-30 mt-1 w-full max-h-56 overflow-y-auto rounded-xl bg-[var(--surface)] border border-[var(--border)] shadow-xl">
          {results.length === 0 ? <li className="px-3 py-2 text-xs text-[var(--text-muted)]">{empty}</li> : results.map((r, i) => (
            <li key={i}>
              <button type="button" role="option" aria-selected={false} className="w-full text-left px-3 py-2 text-xs hover:bg-[var(--card-subtle)]" onMouseDown={(e) => e.preventDefault()} onClick={() => { onPick(r); setOpen(false); setText(''); }}>
                {render(r)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Registered brides/customers. */
export function CustomerPicker({ value, onChange, id }: { value: { id: number; name: string } | null; onChange: (c: CustomerOption | null) => void; id?: string }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const results = useLookup(open, text, (q) => stockApi.customers(q));
  if (value) return <Chosen onClear={() => onChange(null)}><span className="font-semibold">{value.name}</span></Chosen>;
  return (
    <Lookup id={id} placeholder="Search bride / customer name or phone" label="Bride or customer" results={results} empty="No registered customer found."
      render={(c) => <><span className="font-semibold">{c.name}</span> <span className="text-[var(--text-muted)]">· {c.phone} · {c.bookings} booking{c.bookings === 1 ? '' : 's'}{c.lastEventDate ? ` · ${c.lastEventDate}` : ''}</span></>}
      onPick={onChange} text={text} setText={setText} open={open} setOpen={setOpen} />
  );
}

/** Bookings (code, customer, date); limited to one customer's bookings when a customer is chosen. */
export function BookingPicker({ value, onChange, customerId }: { value: BookingOption | null; onChange: (b: BookingOption | null) => void; customerId?: number | null }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const results = useLookup(open, text, (q) => stockApi.bookings(q, customerId), [customerId]);
  if (value) return <Chosen onClear={() => onChange(null)}><span className="font-mono font-semibold">{value.code}</span> · {value.customerName} · {value.eventDate}</Chosen>;
  return (
    <Lookup placeholder={customerId ? "Choose one of this customer's bookings" : 'Booking code or customer name'} label="Related booking" results={results}
      empty={customerId ? 'This customer has no bookings.' : 'No booking found.'}
      render={(b) => <><span className="font-mono font-semibold">{b.code}</span> · {b.customerName} <span className="text-[var(--text-muted)]">· {b.packageName} · {b.eventDate} · {b.status}</span></>}
      onPick={onChange} text={text} setText={setText} open={open} setOpen={setOpen} />
  );
}
