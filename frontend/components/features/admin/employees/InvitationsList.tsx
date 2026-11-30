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
          <ul className="divide-y divide-[var(--border)]">
            {shown.map((i) => (
              <li key={i.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm">{i.inviteeName}</span>
                    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${STATUS_CLS[i.status]}`}>{STATUS_LABEL[i.status]}</span>
                  </div>
                  <div className="text-[var(--text-muted)]">{i.roleLabel} · proposed {birr(i.proposedSalary)} / month{i.phone ? ` · ${i.phone}` : ''}{i.email ? ` · ${i.email}` : ''}</div>
                  <div className="text-[var(--text-muted)]">
                    Created {dateLabel(i.createdAt)} · {i.status === 'accepted' ? `accepted ${dateLabel(i.acceptedAt, true)}` : i.status === 'revoked' ? `revoked ${dateLabel(i.revokedAt)}` : `${i.status === 'expired' ? 'expired' : 'expires'} ${dateLabel(i.expiresAt, true)}`}
                    {i.sendCount > 1 ? ` · link sent ${i.sendCount} times` : ''}
                  </div>
                  {i.employee && <div className="text-emerald-700 dark:text-emerald-400">Joined as {i.employee.fullName} ({i.employee.employeeCode})</div>}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {i.status === 'pending' && i.token && <CopyButton text={invitationLink(i.token)} label="Copy link" />}
                  {(i.status === 'pending' || i.status === 'expired') && (
                    <button type="button" disabled={busyId === i.id} onClick={() => act(i.id, () => employeesApi.resend(i.id), `New link created for ${i.inviteeName}; the old link no longer works.`)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-[var(--border)] hover:bg-[var(--card-subtle)] disabled:opacity-50">
                      <RotateCw className="w-3.5 h-3.5" /> Resend (new link)
                    </button>
                  )}
                  {i.status === 'pending' && (
                    <button type="button" disabled={busyId === i.id} onClick={() => setRevoking(i)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 disabled:opacity-50">
                      <Ban className="w-3.5 h-3.5" /> Revoke
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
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
