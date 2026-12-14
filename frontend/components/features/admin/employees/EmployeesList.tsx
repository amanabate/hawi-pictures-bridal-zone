import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Search, ChevronLeft, ChevronRight, MoreVertical, UserRound, FilterX, FileDown } from 'lucide-react';
import { birr, dateLabel, EmployeeRow, employeesApi, EmploymentStatus, ROLE_OPTIONS } from '@/lib/employees';
import { cardClass, EmploymentPill, ErrorBox, inputClass, plainButton, Spinner } from './ui';
import EmployeeProfileDialog, { ProfileSection } from './EmployeeProfileDialog';
import { exportTableToPDF } from '@/lib/pdf-export';

type Counts = Record<'all' | EmploymentStatus, number>;

const ACTIONS: Array<[ProfileSection, string]> = [
  ['overview', 'View profile'],
  ['edit', 'Edit employee'],
  ['role', 'Change role'],
  ['salary', 'Update salary'],
  ['overview', 'Activate / deactivate'],
  ['history', 'View salary history']
];

function RowMenu({ onPick }: { onPick: (s: ProfileSection) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div ref={ref} className="relative inline-block" onClick={(e) => e.stopPropagation()}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label="Employee actions" onClick={() => setOpen((o) => !o)} className="p-1.5 rounded-lg border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]">
        <MoreVertical className="w-4 h-4" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-20 mt-1 w-48 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xl py-1">
          {ACTIONS.map(([section, label]) => (
            <button
              key={label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onPick(section);
              }}
              className="block w-full text-left px-3 py-2 text-xs text-[var(--text)] hover:bg-[var(--card-subtle)]"
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function EmployeesList({ reloadKey, onNotice }: { reloadKey: number; onNotice: (m: string) => void }) {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(10);
  const [rows, setRows] = useState<EmployeeRow[] | null>(null);
  const [meta, setMeta] = useState({ page: 1, perPage: 10, total: 0, lastPage: 1 });
  const [counts, setCounts] = useState<Counts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<{ id: number; section: ProfileSection } | null>(null);
  const [localReload, setLocalReload] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchList = useCallback(() => {
    const p = new URLSearchParams({ page: String(page), perPage: String(perPage) });
    if (search) p.set('search', search);
    if (role) p.set('role', role);
    if (status) p.set('status', status);
    return employeesApi
      .list(p)
      .then((r) => {
        setRows(r.data);
        setMeta(r.meta);
        setCounts(r.counts);
        setError('');
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Could not load employees.'))
      .finally(() => setLoading(false));
  }, [page, perPage, search, role, status]);
  useEffect(() => {
    void fetchList();
  }, [fetchList, reloadKey, localReload]);

  const filtering = Boolean(searchInput || role || status);
  const change = (fn: () => void) => {
    setLoading(true);
    fn();
    setPage(1);
  };
  const first = meta.total ? (meta.page - 1) * meta.perPage + 1 : 0;
  const last = Math.min(meta.page * meta.perPage, meta.total);

  const exportPdf = () => {
    if (!rows?.length) return;
    
    const pdfData = rows.map(e => ({
      name: e.fullName,
      code: e.employeeCode,
      role: e.roleLabel,
      phone: e.phone,
      salary: birr(e.monthlySalary),
      status: e.status.charAt(0).toUpperCase() + e.status.slice(1),
      joined: dateLabel(e.startDate)
    }));
    
    exportTableToPDF({
      title: 'Employees List',
      subtitle: `${rows.length} employee${rows.length === 1 ? '' : 's'}`,
      columns: [
        { header: 'Name', key: 'name', width: 50 },
        { header: 'Employee ID', key: 'code', width: 30 },
        { header: 'Role', key: 'role', width: 35 },
        { header: 'Phone', key: 'phone', width: 30 },
        { header: 'Monthly Salary', key: 'salary', width: 30 },
        { header: 'Status', key: 'status', width: 25 },
        { header: 'Joined', key: 'joined', width: 25 }
      ],
      data: pdfData,
      filename: `hawi_employees_${new Date().toISOString().slice(0, 10)}.pdf`,
      orientation: 'landscape',
      footerText: 'Employee Management · My Employees'
    });
  };

  return (
    <div className="space-y-4">
      <div className={`${cardClass} p-4 space-y-3`}>
        <div className="flex flex-col md:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input type="search" aria-label="Search employees" className={`${inputClass} pl-9`} placeholder="Search by name, employee ID or phone…" value={searchInput} onChange={(e) => { setLoading(true); setSearchInput(e.target.value); }} />
          </div>
          <select aria-label="Filter by role" className={`${inputClass} md:w-44`} value={role} onChange={(e) => change(() => setRole(e.target.value))}>
            <option value="">All roles</option>
            {ROLE_OPTIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
          <select aria-label="Filter by status" className={`${inputClass} md:w-44`} value={status} onChange={(e) => change(() => setStatus(e.target.value))}>
            <option value="">All statuses{counts ? ` (${counts.all})` : ''}</option>
            <option value="active">Active{counts ? ` (${counts.active})` : ''}</option>
            <option value="inactive">Inactive{counts ? ` (${counts.inactive})` : ''}</option>
            <option value="suspended">Suspended{counts ? ` (${counts.suspended})` : ''}</option>
          </select>
        </div>
        {filtering && (
          <button type="button" onClick={() => change(() => { setSearchInput(''); setRole(''); setStatus(''); })} className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--gold-text)] hover:underline">
            <FilterX className="w-3.5 h-3.5" /> Clear search & filters
          </button>
        )}
        <div className="flex justify-end">
          <button
            type="button"
            onClick={exportPdf}
            disabled={!rows?.length}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <FileDown className="w-4 h-4" /> Save as PDF
          </button>
        </div>
      </div>

      <ErrorBox message={error} />

      <div className={`${cardClass} overflow-hidden`} aria-busy={loading}>
        {rows === null ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <div className="p-10 text-center space-y-1">
            <UserRound className="w-8 h-8 mx-auto text-[var(--text-muted)]" />
            <p className="text-sm font-semibold">{filtering ? 'No employees match your search or filters' : 'No employees yet'}</p>
            {!filtering && <p className="text-xs text-[var(--text-muted)]">Use “Create employee” or “Invite employee” above to add your team.</p>}
          </div>
        ) : (
          <>
            <div className={`hidden md:block overflow-x-auto transition-opacity ${loading ? 'opacity-50' : ''}`}>
              <table className="w-full text-xs">
                <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] text-[10px] uppercase tracking-wider">
                  <tr>
                    <th className="text-left font-semibold px-4 py-3">Employee</th>
                    <th className="text-left font-semibold px-3 py-3">Employee ID</th>
                    <th className="text-left font-semibold px-3 py-3">Role</th>
                    <th className="text-left font-semibold px-3 py-3">Phone</th>
                    <th className="text-right font-semibold px-3 py-3">Monthly salary</th>
                    <th className="text-left font-semibold px-3 py-3">Status</th>
                    <th className="text-left font-semibold px-3 py-3">Joined</th>
                    <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((e) => (
                    <tr key={e.id} tabIndex={0} onClick={() => setOpen({ id: e.id, section: 'overview' })} onKeyDown={(ev) => ev.key === 'Enter' && setOpen({ id: e.id, section: 'overview' })} className="border-t border-[var(--border)] cursor-pointer hover:bg-[var(--card-subtle)] focus:outline-none focus:bg-[var(--card-subtle)]">
                      <td className="px-4 py-3 font-semibold">{e.fullName}{e.email && <div className="font-normal text-[var(--text-muted)]">{e.email}</div>}</td>
                      <td className="px-3 py-3 font-mono text-[var(--gold-text)]">{e.employeeCode}</td>
                      <td className="px-3 py-3">{e.roleLabel}</td>
                      <td className="px-3 py-3 font-mono">{e.phone}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{birr(e.monthlySalary)}</td>
                      <td className="px-3 py-3"><EmploymentPill status={e.status} /></td>
                      <td className="px-3 py-3">{dateLabel(e.startDate)}</td>
                      <td className="px-4 py-3 text-right"><RowMenu onPick={(section) => setOpen({ id: e.id, section })} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className={`md:hidden divide-y divide-[var(--border)] ${loading ? 'opacity-50' : ''}`}>
              {rows.map((e) => (
                <li key={e.id} className="p-4 flex items-start justify-between gap-3" onClick={() => setOpen({ id: e.id, section: 'overview' })}>
                  <div className="min-w-0 text-xs space-y-0.5">
                    <div className="font-semibold text-sm truncate">{e.fullName}</div>
                    <div className="text-[var(--text-muted)]"><span className="font-mono text-[var(--gold-text)]">{e.employeeCode}</span> · {e.roleLabel}</div>
                    <div className="text-[var(--text-muted)] font-mono">{e.phone}</div>
                    <div>{birr(e.monthlySalary)} / month · joined {dateLabel(e.startDate)}</div>
                    <EmploymentPill status={e.status} />
                  </div>
                  <RowMenu onPick={(section) => setOpen({ id: e.id, section })} />
                </li>
              ))}
            </ul>
          </>
        )}
        {meta.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-[var(--border)] text-xs text-[var(--text-muted)]">
            <span>Showing <span className="font-semibold text-[var(--text)]">{first}–{last}</span> of <span className="font-semibold text-[var(--text)]">{meta.total}</span> employees</span>
            <div className="flex items-center gap-2">
              <select aria-label="Rows per page" className="px-2 py-1 rounded-lg bg-[var(--input-bg)] border border-[var(--border)] text-[var(--text)]" value={perPage} onChange={(e) => change(() => setPerPage(Number(e.target.value)))}>
                {[10, 25, 50].map((n) => <option key={n} value={n}>{n} / page</option>)}
              </select>
              <button type="button" aria-label="Previous page" disabled={meta.page <= 1} onClick={() => { setLoading(true); setPage((p) => p - 1); }} className={plainButton}><ChevronLeft className="w-4 h-4" /></button>
              <span className="tabular-nums">Page {meta.page} of {meta.lastPage}</span>
              <button type="button" aria-label="Next page" disabled={meta.page >= meta.lastPage} onClick={() => { setLoading(true); setPage((p) => p + 1); }} className={plainButton}><ChevronRight className="w-4 h-4" /></button>
            </div>
          </div>
        )}
      </div>

      {open && (
        <EmployeeProfileDialog
          employeeId={open.id}
          initialSection={open.section}
          onClose={() => setOpen(null)}
          onChanged={() => setLocalReload((k) => k + 1)}
          onNotice={onNotice}
        />
      )}
    </div>
  );
}
