import React, { useCallback, useEffect, useState } from 'react';
import { MailPlus, RotateCw, Ban, Inbox } from 'lucide-react';
import { birr, dateLabel, employeesApi, Invitation, invitationLink } from '@/lib/employees';
import { cardClass, ConfirmDialog, ErrorBox, Spinner } from './ui';
import { CopyButton } from './EmployeeForms';

const STATUS_CLS: Record<Invitation['status'], string> = {
  pending: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30',
  accepted: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  expired: 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30',
  revoked: 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border-zinc-500/30'
};
const STATUS_LABEL: Record<Invitation['status'], string> = { pending: 'Pending', accepted: 'Accepted', expired: 'Expired', revoked: 'Revoked' };

/** My Employees → Invitations. */
export default function InvitationsList({ reloadKey, onNotice }: { reloadKey: number; onNotice: (m: string) => void }) {
  const [rows, setRows] = useState<Invitation[] | null>(null);
  const [counts, setCounts] = useState<Record<Invitation['status'], number> | null>(null);
  const [filter, setFilter] = useState<'' | Invitation['status']>('');
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [revoking, setRevoking] = useState<Invitation | null>(null);

  const load = useCallback(
    () =>
      employeesApi
        .invitations()
        .then((r) => {
          setRows(r.data);
          setCounts(r.counts);
          setError('');
        })
        .catch((err) => setError(err instanceof Error ? err.message : 'Could not load invitations.')),
    []
  );
  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  const act = async (id: number, fn: () => Promise<Invitation>, message: string) => {
    setBusyId(id);
    setError('');
    try {
      await fn();
      onNotice(message);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the invitation.');
    } finally {
      setBusyId(null);
    }
  };

  const shown = (rows ?? []).filter((r) => !filter || r.status === filter);

  return (
    <div className="space-y-4">
      <div className={`${cardClass} p-3 flex flex-wrap items-center gap-2`}>
        {([['', 'All'], ['pending', 'Pending'], ['accepted', 'Accepted'], ['expired', 'Expired'], ['revoked', 'Revoked']] as const).map(([v, label]) => (
          <button
            key={label}
            type="button"
            aria-pressed={filter === v}
            onClick={() => setFilter(v)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-bold border ${filter === v ? 'bg-[var(--gold)] text-black border-[var(--gold)]' : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'}`}
          >
            {label}
            {counts && v ? ` (${counts[v]})` : counts ? ` (${Object.values(counts).reduce((a, b) => a + b, 0)})` : ''}
          </button>
        ))}
      </div>

      <ErrorBox message={error} />

      <div className={`${cardClass} overflow-hidden`}>
        {rows === null ? (
          <Spinner />
        ) : shown.length === 0 ? (
          <div className="p-10 text-center space-y-1">
            {rows.length === 0 ? <MailPlus className="w-8 h-8 mx-auto text-[var(--text-muted)]" /> : <Inbox className="w-8 h-8 mx-auto text-[var(--text-muted)]" />}
            <p className="text-sm font-semibold">{rows.length === 0 ? 'No invitations yet' : 'No invitations with this status'}</p>
            {rows.length === 0 && <p className="text-xs text-[var(--text-muted)]">Use “Invite employee” to create a single-use sign-up link.</p>}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="text-left py-2.5 px-4">Name</th>
                  <th className="text-left py-2.5 px-4">Status</th>
                  <th className="text-left py-2.5 px-4">Role</th>
                  <th className="text-right py-2.5 px-4">Proposed Salary</th>
                  <th className="text-left py-2.5 px-4">Contact</th>
                  <th className="text-left py-2.5 px-4">Timeline</th>
                  <th className="text-right py-2.5 px-4">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {shown.map((i) => (
                  <tr key={i.id} className="hover:bg-[var(--card-subtle)]">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[var(--text)]">{i.inviteeName}</div>
                      {i.employee && (
                        <div className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-0.5">
                          Joined: {i.employee.fullName} ({i.employee.employeeCode})
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <span className={`px-2 py-1 rounded-full border text-[10px] font-bold whitespace-nowrap ${STATUS_CLS[i.status]}`}>
                        {STATUS_LABEL[i.status]}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span className="text-[var(--text)]">{i.roleLabel}</span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <span className="font-mono font-semibold">{birr(i.proposedSalary)}</span>
                      <div className="text-[10px] text-[var(--text-muted)]">per month</div>
                    </td>
                    <td className="py-3 px-4">
                      {i.phone && <div className="text-[var(--text)]">{i.phone}</div>}
                      {i.email && <div className="text-[var(--text-muted)] text-[11px]">{i.email}</div>}
                      {!i.phone && !i.email && <span className="text-[var(--text-muted)]">—</span>}
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-[var(--text-muted)] space-y-0.5">
                        <div>Created: {dateLabel(i.createdAt)}</div>
                        {i.status === 'accepted' && <div className="text-emerald-700 dark:text-emerald-400">Accepted: {dateLabel(i.acceptedAt, true)}</div>}
                        {i.status === 'revoked' && <div className="text-red-600 dark:text-red-400">Revoked: {dateLabel(i.revokedAt)}</div>}
                        {i.status === 'expired' && <div className="text-amber-700 dark:text-amber-400">Expired: {dateLabel(i.expiresAt, true)}</div>}
                        {i.status === 'pending' && <div>Expires: {dateLabel(i.expiresAt, true)}</div>}
                        {i.sendCount > 1 && <div className="text-[10px]">Link sent {i.sendCount} times</div>}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-2">
                        {i.status === 'pending' && i.token && <CopyButton text={invitationLink(i.token)} label="Copy link" />}
                        {(i.status === 'pending' || i.status === 'expired') && (
                          <button 
                            type="button" 
                            disabled={busyId === i.id} 
                            onClick={() => act(i.id, () => employeesApi.resend(i.id), `New link created for ${i.inviteeName}; the old link no longer works.`)} 
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold border border-[var(--border)] hover:bg-[var(--card-subtle)] disabled:opacity-50"
                            title="Resend invitation"
                          >
                            <RotateCw className="w-3 h-3" />
                          </button>
                        )}
                        {i.status === 'pending' && (
                          <button 
                            type="button" 
                            disabled={busyId === i.id} 
                            onClick={() => setRevoking(i)} 
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 disabled:opacity-50"
                            title="Revoke invitation"
                          >
                            <Ban className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {revoking && (
        <ConfirmDialog
          title={`Revoke invitation for ${revoking.inviteeName}?`}
          message={<p>The link stops working immediately. You can create a new invitation later.</p>}
          confirmLabel="Revoke"
          danger
          busy={busyId === revoking.id}
          onCancel={() => setRevoking(null)}
          onConfirm={async () => {
            const target = revoking;
            await act(target.id, () => employeesApi.revoke(target.id), `Invitation for ${target.inviteeName} revoked.`);
            setRevoking(null);
          }}
        />
      )}
    </div>
  );
}
