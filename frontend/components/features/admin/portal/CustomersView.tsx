import React, { useCallback, useEffect, useState } from 'react';
import { CalendarPlus, Pencil, Phone, Search, UserPlus, Users, FileDown } from 'lucide-react';
import { customersApi, CustomerDetail, CustomerRow, eventDateLabel, PERIOD_SHORT } from '@/lib/portal';
import { isValidLocalMobile, toLocalMobileDigits } from '@/lib/phone';
import { birr, dateLabel } from '@/lib/employees';
import { cardClass, Dialog, ErrorBox, goldButton, inputClass, labelClass, plainButton, Spinner } from '../employees/ui';
import { AssignmentPill, BookingStatusPill, EmptyState, PageHeader } from './parts';
import { exportTableToPDF } from '@/lib/pdf-export';

/** Customers (owner and receptionist): register, search, update contact details, booking history. */
export default function CustomersView({ onNewBooking, onOpenBooking }: {
  onNewBooking: (c: { fullName: string; phone: string; telegramUsername: string | null }) => void;
  onOpenBooking: (bookingId: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<CustomerRow[] | null>(null);
  const [meta, setMeta] = useState<{ total: number; lastPage: number } | null>(null);
  const [error, setError] = useState('');
  const [registering, setRegistering] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let alive = true;
    const params = new URLSearchParams({ page: String(page), perPage: '25' });
    if (query) params.set('search', query);
    customersApi
      .list(params)
      .then((res) => {
        if (!alive) return;
        setRows(res.data);
        setMeta(res.meta);
        setError('');
      })
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load customers.'));
    return () => {
      alive = false;
    };
  }, [query, page, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  const exportPdf = () => {
    if (!rows?.length) return;
    
    const pdfData = rows.map(c => ({
      name: c.fullName,
      phone: c.phone,
      telegram: c.telegramUsername || '—',
      email: c.email || '—',
      bookingsCount: c.bookingsCount,
      lastBooking: c.lastEventDate ? dateLabel(c.lastEventDate) : 'Never'
    }));
    
    exportTableToPDF({
      title: 'Customers List',
      subtitle: `${rows.length} customer${rows.length === 1 ? '' : 's'}${query ? ` matching "${query}"` : ''}`,
      columns: [
        { header: 'Name', key: 'name', width: 50 },
        { header: 'Phone', key: 'phone', width: 30 },
        { header: 'Telegram', key: 'telegram', width: 30 },
        { header: 'Email', key: 'email', width: 50 },
        { header: 'Bookings', key: 'bookingsCount', width: 20 },
        { header: 'Last Booking', key: 'lastBooking', width: 30 }
      ],
      data: pdfData,
      filename: `hawi_customers_${new Date().toISOString().slice(0, 10)}.pdf`,
      orientation: 'landscape',
      footerText: 'Customer Management'
    });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customers"
        subtitle={meta ? `${meta.total} customer${meta.total === 1 ? '' : 's'}` : 'Brides, grooms and booking representatives'}
        actions={
          <div className="flex gap-2">
            <button
              type="button"
              onClick={exportPdf}
              disabled={!rows?.length}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <FileDown className="w-4 h-4" /> Save PDF
            </button>
            <button type="button" className={goldButton} onClick={() => setRegistering(true)}>
              <UserPlus className="w-4 h-4" /> Register customer
            </button>
          </div>
        }
      />

      <div className="relative max-w-md">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
        <input className={`${inputClass} pl-9`} placeholder="Search name, phone, Telegram or email" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search customers" />
      </div>

      <ErrorBox message={error} />
      <div className={`${cardClass} overflow-hidden`}>
        {rows === null ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <EmptyState icon={Users} title={query ? 'No customer matches your search' : 'No customers yet'} hint="Register a customer, or they are added automatically with their first booking." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider border-b border-[var(--border)]">
                <tr>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Phone</th>
                  <th className="py-3 px-4">Telegram</th>
                  <th className="py-3 px-4 text-right">Bookings</th>
                  <th className="py-3 px-4">Latest event</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {rows.map((c) => (
                  <tr key={c.id} className="hover:bg-[var(--card-subtle)]">
                    <td className="py-3 px-4">
                      <button type="button" className="font-semibold text-[var(--text)] hover:text-[var(--gold-text)] text-left" onClick={() => setOpenId(c.id)}>{c.fullName}</button>
                      {c.email && <div className="text-[11px] text-[var(--text-muted)]">{c.email}</div>}
                    </td>
                    <td className="py-3 px-4 font-mono text-[var(--gold-text)] whitespace-nowrap">{c.phone}</td>
                    <td className="py-3 px-4 font-mono text-sky-600 dark:text-sky-400">{c.telegramUsername ? `@${c.telegramUsername}` : '—'}</td>
                    <td className="py-3 px-4 text-right tabular-nums">{c.bookingsCount}</td>
                    <td className="py-3 px-4 whitespace-nowrap">{c.lastEventDate ? dateLabel(c.lastEventDate) : '—'}</td>
                    <td className="py-3 px-4">
                      <div className="flex justify-end gap-1.5">
                        <a href={`tel:${c.phone}`} className={plainButton} aria-label={`Call ${c.fullName}`}><Phone className="w-3.5 h-3.5" /></a>
                        <button type="button" className={plainButton} onClick={() => setOpenId(c.id)}>Open</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {meta && meta.lastPage > 1 && (
        <div className="flex items-center justify-center gap-2 text-xs">
          <button type="button" className={plainButton} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
          <span className="text-[var(--text-muted)]">Page {page} of {meta.lastPage}</span>
          <button type="button" className={plainButton} disabled={page >= meta.lastPage} onClick={() => setPage((p) => p + 1)}>Next</button>
        </div>
      )}

      {registering && (
        <CustomerForm
          onClose={() => setRegistering(false)}
          onSaved={(c) => {
            setRegistering(false);
            reload();
            setOpenId(c.id);
          }}
        />
      )}
      {openId !== null && (
        <CustomerDialog
          id={openId}
          onClose={() => setOpenId(null)}
          onChanged={reload}
          onNewBooking={(c) => {
            setOpenId(null);
            onNewBooking(c);
          }}
          onOpenBooking={(bookingId) => {
            setOpenId(null);
            onOpenBooking(bookingId);
          }}
        />
      )}
    </div>
  );
}

function CustomerForm({ existing, onClose, onSaved }: { existing?: CustomerDetail; onClose: () => void; onSaved: (c: CustomerDetail) => void }) {
  const [form, setForm] = useState({
    fullName: existing?.fullName ?? '',
    phone: existing?.phone ?? '',
    telegramUsername: existing?.telegramUsername ?? '',
    email: existing?.email ?? '',
    notes: existing?.notes ?? ''
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!form.fullName.trim()) return setError('Enter the customer’s name.');
    if (!isValidLocalMobile(form.phone)) return setError('Enter a valid Ethiopian mobile number (09…).');
    const tg = form.telegramUsername.trim().replace(/^@+/, '');
    if (tg && !/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(tg)) return setError('Telegram username must be 5–32 letters, numbers or underscores, starting with a letter.');
    setSaving(true);
    try {
      const body = { fullName: form.fullName.trim(), phone: form.phone, telegramUsername: tg || null, email: form.email.trim() || null, notes: form.notes.trim() || null };
      onSaved(existing ? await customersApi.update(existing.id, body) : await customersApi.create(body));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
      setSaving(false);
    }
  };

  return (
    <Dialog title={existing ? 'Update contact details' : 'Register customer'} subtitle={existing ? 'Changes also apply to this customer’s bookings; the assigned team is told.' : undefined} onClose={onClose} labelledBy="customer-form-title">
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className={labelClass} htmlFor="cu-name">Full name</label>
          <input id="cu-name" className={inputClass} maxLength={255} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelClass} htmlFor="cu-phone">Phone</label>
            <input id="cu-phone" type="tel" inputMode="numeric" className={`${inputClass} font-mono`} value={form.phone} onChange={(e) => setForm({ ...form, phone: toLocalMobileDigits(e.target.value) })} placeholder="09xxxxxxxx" />
          </div>
          <div>
            <label className={labelClass} htmlFor="cu-tg">Telegram (optional)</label>
            <input id="cu-tg" className={inputClass} maxLength={33} value={form.telegramUsername} onChange={(e) => setForm({ ...form, telegramUsername: e.target.value })} placeholder="@username" />
          </div>
        </div>
        <div>
          <label className={labelClass} htmlFor="cu-email">Email (optional)</label>
          <input id="cu-email" type="email" className={inputClass} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </div>
        <div>
          <label className={labelClass} htmlFor="cu-notes">Notes (optional)</label>
          <textarea id="cu-notes" className={`${inputClass} min-h-16`} maxLength={2000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </div>
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={plainButton} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={goldButton} disabled={saving}>{saving ? 'Saving…' : existing ? 'Save changes' : 'Register'}</button>
        </div>
      </form>
    </Dialog>
  );
}

function CustomerDialog({ id, onClose, onChanged, onNewBooking, onOpenBooking }: {
  id: number;
  onClose: () => void;
  onChanged: () => void;
  onNewBooking: (c: { fullName: string; phone: string; telegramUsername: string | null }) => void;
  onOpenBooking: (bookingId: string) => void;
}) {
  const [c, setC] = useState<CustomerDetail | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    customersApi.get(id).then(setC).catch((err) => setError(err instanceof Error ? err.message : 'Could not load the customer.'));
  }, [id]);

  if (editing && c) {
    return (
      <CustomerForm
        existing={c}
        onClose={() => setEditing(false)}
        onSaved={(saved) => {
          setC(saved);
          setEditing(false);
          onChanged();
        }}
      />
    );
  }

  return (
    <Dialog title={c?.fullName ?? 'Customer'} subtitle={c ? `Customer since ${dateLabel(c.createdAt)}` : undefined} onClose={onClose} labelledBy="customer-title" wide>
      <ErrorBox message={error} />
      {!c ? (
        !error && <Spinner />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <a href={`tel:${c.phone}`} className={plainButton}><Phone className="w-3.5 h-3.5" /> {c.phone}</a>
            {c.telegramUsername && <a href={`https://t.me/${c.telegramUsername}`} target="_blank" rel="noreferrer" className={plainButton}>@{c.telegramUsername}</a>}
            {c.email && <span className="text-[var(--text-muted)]">{c.email}</span>}
            <span className="flex-1" />
            <button type="button" className={plainButton} onClick={() => setEditing(true)}><Pencil className="w-3.5 h-3.5" /> Update contact</button>
            <button type="button" className={goldButton} onClick={() => onNewBooking({ fullName: c.fullName, phone: c.phone, telegramUsername: c.telegramUsername })}>
              <CalendarPlus className="w-4 h-4" /> New booking
            </button>
          </div>
          {c.notes && <p className="text-xs p-3 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] whitespace-pre-line">{c.notes}</p>}

          <h4 className="font-serif font-bold text-[var(--text)]">Booking history ({c.bookings.length})</h4>
          {c.bookings.length === 0 ? (
            <EmptyState icon={CalendarPlus} title="No bookings yet" />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
              <table className="w-full text-xs">
                <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="text-left py-2.5 px-3">Booking</th>
                    <th className="text-left py-2.5 px-3">Date</th>
                    <th className="text-left py-2.5 px-3">Status</th>
                    <th className="text-right py-2.5 px-3">Price</th>
                    <th className="text-right py-2.5 px-3">Paid</th>
                    <th className="text-right py-2.5 px-3">Balance</th>
                    <th className="text-left py-2.5 px-3">Team</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {c.bookings.map((b) => (
                    <tr key={b.id} className="hover:bg-[var(--card-subtle)] cursor-pointer" onClick={() => onOpenBooking(b.id)}>
                      <td className="py-2.5 px-3">
                        <div className="font-mono font-semibold text-[var(--gold-text)]">{b.bookingCode}</div>
                        <div className="text-[var(--text-muted)]">{b.packageName}</div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">{eventDateLabel(b.eventDate)}<div className="text-[var(--text-muted)]">{PERIOD_SHORT[b.period]}</div></td>
                      <td className="py-2.5 px-3"><BookingStatusPill status={b.status} /></td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{birr(b.price)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{birr(b.received)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{birr(b.remaining)}</td>
                      <td className="py-2.5 px-3">
                        <div className="flex flex-col gap-1">
                          {b.team.length === 0 ? <span className="text-[var(--text-muted)]">—</span> : b.team.map((t, i) => (
                            <span key={i} className="flex items-center gap-1.5">{t.name} <AssignmentPill status={t.status} /></span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}
