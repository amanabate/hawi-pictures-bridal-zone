import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, Megaphone, Send } from 'lucide-react';
import { announceUnreadChanged, NEW_NOTIFICATION_EVENT, notificationsApi, StudioNotification } from '@/lib/portal';
import PushAlertsCard from './PushAlertsCard';
import { ROLE_OPTIONS, EmployeeRole } from '@/lib/employees';
import { cardClass, Dialog, ErrorBox, goldButton, inputClass, labelClass, plainButton, Spinner } from '../employees/ui';
import { EmptyState, NotificationItem, PageHeader } from './parts';

/** Own notifications (every role). The owner can also send announcements to employees. */
export default function NotificationsView({ canAnnounce = false, onOpenBooking, onOpenNotification }: {
  canAnnounce?: boolean;
  onOpenBooking?: (bookingId: string) => void;
  /** Takes the person to what the notification is about (e.g. My Salary); return true when handled. */
  onOpenNotification?: (n: StudioNotification) => boolean;
}) {
  const [items, setItems] = useState<StudioNotification[]>([]);
  const [meta, setMeta] = useState<{ page: number; hasMore: boolean; unread: number } | null>(null);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [composing, setComposing] = useState(false);
  const [notice, setNotice] = useState('');

  // State changes only when the request settles (callers set `loading` before asking).
  const load = useCallback(
    (page = 1) =>
      notificationsApi
        .list(page, unreadOnly)
        .then((res) => {
          setItems((prev) => (page === 1 ? res.data : [...prev, ...res.data]));
          setMeta(res.meta);
          setError('');
        })
        .catch((err) => setError(err instanceof Error ? err.message : 'Could not load notifications.'))
        .finally(() => setLoading(false)),
    [unreadOnly]
  );

  useEffect(() => {
    void load(1);
    // a new notification arrived while this page is open: show it at once
    const onNew = () => void load(1);
    window.addEventListener(NEW_NOTIFICATION_EVENT, onNew);
    return () => window.removeEventListener(NEW_NOTIFICATION_EVENT, onNew);
  }, [load]);

  const loadMore = (page: number) => {
    setLoading(true);
    void load(page);
  };

  const open = async (n: StudioNotification) => {
    if (!n.readAt) {
      try {
        const updated = await notificationsApi.read(n.id);
        setItems((list) => list.map((x) => (x.id === n.id ? updated : x)));
        setMeta((m) => (m ? { ...m, unread: Math.max(0, m.unread - 1) } : m));
        announceUnreadChanged();
      } catch {
        /* still open it */
      }
    }
    if (onOpenNotification?.(n)) return;
    if (n.bookingId && onOpenBooking) onOpenBooking(n.bookingId);
  };

  const readAll = async () => {
    try {
      await notificationsApi.readAll();
      announceUnreadChanged();
      setLoading(true);
      void load(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update notifications.');
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <PageHeader
        title="Notifications"
        subtitle={meta ? `${meta.unread} unread` : 'Assignments, booking changes, reminders and announcements'}
        actions={
          <>
            {canAnnounce && (
              <button type="button" className={goldButton} onClick={() => setComposing(true)}>
                <Megaphone className="w-4 h-4" /> Send announcement
              </button>
            )}
            <button type="button" className={plainButton} onClick={readAll} disabled={!meta?.unread}>
              <CheckCheck className="w-4 h-4" /> Mark all read
            </button>
          </>
        }
      />

      <PushAlertsCard />

      {notice && <div role="status" className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-400">{notice}</div>}

      <div className="flex gap-1 p-1 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] w-fit" role="tablist" aria-label="Filter notifications">
        {[false, true].map((u) => (
          <button
            key={String(u)}
            type="button"
            role="tab"
            aria-selected={unreadOnly === u}
            onClick={() => {
              if (u === unreadOnly) return;
              setItems([]);
              setLoading(true);
              setUnreadOnly(u);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${unreadOnly === u ? 'bg-[var(--gold)] text-black' : 'text-[var(--text-muted)] hover:text-[var(--text)]'}`}
          >
            {u ? 'Unread' : 'All'}
          </button>
        ))}
      </div>

      <ErrorBox message={error} />
      <div className={`${cardClass} p-3 sm:p-4 space-y-2`}>
        {items.map((n) => (
          <NotificationItem key={n.id} n={n} onOpen={open} />
        ))}
        {loading && <Spinner />}
        {!loading && items.length === 0 && <EmptyState icon={Bell} title={unreadOnly ? 'No unread notifications' : 'No notifications yet'} hint="New assignments, booking changes, reminders and announcements appear here." />}
        {!loading && meta?.hasMore && (
          <div className="text-center pt-2">
            <button type="button" className={plainButton} onClick={() => loadMore(meta.page + 1)}>Load more</button>
          </div>
        )}
      </div>

      {composing && (
        <AnnouncementDialog
          onClose={() => setComposing(false)}
          onSent={(sent) => {
            setComposing(false);
            setNotice(`Sent to ${sent} ${sent === 1 ? 'person' : 'people'}.`);
            window.setTimeout(() => setNotice(''), 5000);
          }}
        />
      )}
    </div>
  );
}

function AnnouncementDialog({ onClose, onSent }: { onClose: () => void; onSent: (sent: number) => void }) {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [category, setCategory] = useState<'announcement' | 'instruction' | 'schedule_reminder'>('announcement');
  const [audience, setAudience] = useState<'all' | 'roles'>('all');
  const [roles, setRoles] = useState<EmployeeRole[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!title.trim() || !message.trim()) return setError('Enter a title and a message.');
    if (audience === 'roles' && roles.length === 0) return setError('Choose at least one job.');
    setSaving(true);
    try {
      const res = await notificationsApi.announce({ title: title.trim(), message: message.trim(), category, audience, ...(audience === 'roles' ? { roles } : {}) });
      onSent(res.sent);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog title="Send announcement" subtitle="Appears in the employees’ Notifications, and as a push alert on devices that turned alerts on." onClose={onClose} labelledBy="announce-title">
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className={labelClass} htmlFor="an-kind">Type</label>
          <select id="an-kind" className={inputClass} value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
            <option value="announcement">Announcement</option>
            <option value="instruction">Work instruction</option>
            <option value="schedule_reminder">Schedule reminder</option>
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="an-title">Title</label>
          <input id="an-title" className={inputClass} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Studio closed on Monday" />
        </div>
        <div>
          <label className={labelClass} htmlFor="an-msg">Message</label>
          <textarea id="an-msg" className={`${inputClass} min-h-24`} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} />
        </div>
        <fieldset>
          <legend className={labelClass}>Send to</legend>
          <div className="flex flex-wrap gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5"><input type="radio" checked={audience === 'all'} onChange={() => setAudience('all')} /> Everyone</label>
            <label className="inline-flex items-center gap-1.5"><input type="radio" checked={audience === 'roles'} onChange={() => setAudience('roles')} /> Chosen jobs</label>
          </div>
          {audience === 'roles' && (
            <div className="flex flex-wrap gap-2 mt-2">
              {ROLE_OPTIONS.map((r) => {
                const on = roles.includes(r.value);
                return (
                  <button
                    key={r.value}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setRoles((list) => (on ? list.filter((x) => x !== r.value) : [...list, r.value]))}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${on ? 'bg-[var(--gold)] text-black border-[var(--gold)]' : 'border-[var(--border)] text-[var(--text-muted)]'}`}
                  >
                    {r.label}
                  </button>
                );
              })}
            </div>
          )}
        </fieldset>
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className={plainButton} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={goldButton} disabled={saving}>
            <Send className="w-4 h-4" /> {saving ? 'Sending…' : 'Send'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
