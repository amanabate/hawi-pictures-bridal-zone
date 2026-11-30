import React, { useCallback, useEffect, useState } from 'react';
import { Users, MailPlus, Wallet, UserPlus, Send, CheckCircle2, X } from 'lucide-react';
import { employeesApi } from '@/lib/employees';
import { goldButton, plainButton } from './ui';
import { CreateEmployeeDialog, InviteEmployeeDialog } from './EmployeeForms';
import EmployeesList from './EmployeesList';
import InvitationsList from './InvitationsList';
import SalaryManagement from './SalaryManagement';

type Section = 'employees' | 'invitations' | 'salaries';

/** Admin sidebar → My Employees (Studio Owner). */
export default function EmployeesView() {
  const [section, setSection] = useState<Section>('employees');
  const [creating, setCreating] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [notice, setNotice] = useState('');
  const [counts, setCounts] = useState<{ employees: number | null; invitations: number | null }>({ employees: null, invitations: null });

  const loadCounts = useCallback(
    () =>
      employeesApi
        .stats()
        .then((s) => setCounts({ employees: s.activeEmployees, invitations: s.pendingInvitations }))
        .catch(() => setCounts({ employees: null, invitations: null })),
    []
  );
  useEffect(() => {
    void loadCounts();
  }, [loadCounts, reloadKey]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  const refresh = () => setReloadKey((k) => k + 1);
  const tabs: Array<[Section, string, React.ElementType, number | null]> = [
    ['employees', 'All Employees', Users, counts.employees],
    ['invitations', 'Invitations', MailPlus, counts.invitations],
    ['salaries', 'Salary Management', Wallet, null]
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b border-[var(--border)]">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[var(--text)]">My Employees</h1>
          <p className="text-xs text-[var(--text-muted)] mt-1">Your team, their invitations and their monthly salaries.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setInviting(true)} className={plainButton}><Send className="w-3.5 h-3.5" /> Invite employee</button>
          <button type="button" onClick={() => setCreating(true)} className={goldButton}><UserPlus className="w-3.5 h-3.5" /> Create employee</button>
        </div>
      </div>

      <div role="tablist" aria-label="My Employees sections" className="flex gap-1 overflow-x-auto border-b border-[var(--border)] -mt-2">
        {tabs.map(([id, label, Icon, count]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`employees-tab-${id}`}
            aria-selected={section === id}
            onClick={() => setSection(id)}
            className={`relative inline-flex items-center gap-2 px-4 py-3 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${section === id ? 'text-[var(--gold-text)]' : 'text-[var(--text-muted)] hover:text-[var(--text)]'}`}
          >
            <Icon className="w-4 h-4" /> {label}
            {count !== null && (
              <span className={`min-w-[1.5rem] px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${section === id ? 'bg-[var(--gold)] text-black' : 'bg-[var(--card-subtle)] text-[var(--text-muted)] border border-[var(--border)]'}`}>
                {count}
              </span>
            )}
            {section === id && <span className="absolute left-2 right-2 -bottom-px h-0.5 rounded-full bg-[var(--gold)]" />}
          </button>
        ))}
      </div>

      {notice && (
        <div role="status" className="flex items-center justify-between gap-3 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-800 dark:text-emerald-300">
          <span className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 shrink-0" /> {notice}</span>
          <button type="button" aria-label="Dismiss" onClick={() => setNotice('')}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      <div role="tabpanel" aria-labelledby={`employees-tab-${section}`}>
        {section === 'employees' && <EmployeesList reloadKey={reloadKey} onNotice={(m) => { setNotice(m); void loadCounts(); }} />}
        {section === 'invitations' && <InvitationsList reloadKey={reloadKey} onNotice={(m) => { setNotice(m); void loadCounts(); }} />}
        {section === 'salaries' && <SalaryManagement key={reloadKey} onNotice={setNotice} />}
      </div>

      {creating && (
        <CreateEmployeeDialog
          onClose={() => setCreating(false)}
          onCreated={(e) => {
            setNotice(`${e.fullName} (${e.employeeCode}) was created and is active.`);
            setSection('employees');
            refresh();
          }}
        />
      )}
      {inviting && (
        <InviteEmployeeDialog
          onClose={() => setInviting(false)}
          onInvited={(i) => {
            setNotice(`Invitation link created for ${i.inviteeName}.`);
            setSection('invitations');
            refresh();
          }}
        />
      )}
    </div>
  );
}
