import React from 'react';
import { CheckCircle2, CircleDashed, Clock, Bell, CalendarClock, Megaphone, ClipboardList, UserX, CalendarX2, UserPlus, Users, Wallet, Boxes } from 'lucide-react';
import { ASSIGNMENT_LABEL, AssignmentStatus, BookingStatus, NOTIFICATION_KIND_LABEL, StudioNotification, timeAgo } from '@/lib/portal';

/** Building blocks shared by the employee portals and the front desk pages. */

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <div className="pb-5 border-b border-[var(--border)] flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[var(--text)]">{title}</h1>
        {subtitle && <p className="text-xs text-[var(--text-muted)] mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({ label, value, hint, icon: Icon, tone = 'gold', onClick }: {
  label: string; value: React.ReactNode; hint?: string; icon: React.ElementType; tone?: 'gold' | 'amber' | 'sky' | 'emerald' | 'zinc'; onClick?: () => void;
}) {
  const toneCls = {
    gold: 'text-[var(--gold)]',
    amber: 'text-amber-600 dark:text-amber-400',
    sky: 'text-sky-600 dark:text-sky-400',
    emerald: 'text-emerald-600 dark:text-emerald-400',
    zinc: 'text-[var(--text-muted)]'
  }[tone];
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      {...(onClick ? { type: 'button' as const, onClick } : {})}
      className={`text-left p-4 sm:p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm ${onClick ? 'hover:border-[var(--gold)]/50 transition-colors' : ''}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{label}</span>
        <Icon className={`w-4 h-4 shrink-0 ${toneCls}`} aria-hidden="true" />
      </div>
      <div className="font-serif text-2xl sm:text-3xl font-bold text-[var(--text)] mt-2 tabular-nums">{value}</div>
      {hint && <div className="text-[11px] text-[var(--text-muted)] mt-1">{hint}</div>}
    </Tag>
  );
}

const ASSIGNMENT_PILL: Record<AssignmentStatus, { cls: string; Icon: React.ElementType }> = {
  pending: { cls: 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30', Icon: Clock },
  in_progress: { cls: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30', Icon: CircleDashed },
  completed: { cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30', Icon: CheckCircle2 }
};

export function AssignmentPill({ status }: { status: AssignmentStatus }) {
  const { cls, Icon } = ASSIGNMENT_PILL[status];
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold whitespace-nowrap ${cls}`}>
      <Icon className="w-3 h-3" aria-hidden="true" /> {ASSIGNMENT_LABEL[status]}
    </span>
  );
}

const BOOKING_PILL: Record<BookingStatus, string> = {
  pending: 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30',
  confirmed: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  completed: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30',
  rejected: 'bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/30',
  cancelled: 'bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/30',
  expired: 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border-zinc-500/30'
};

export function BookingStatusPill({ status }: { status: BookingStatus }) {
  return (
    <span className={`inline-flex px-2 py-0.5 rounded-full border text-[10px] font-bold capitalize whitespace-nowrap ${BOOKING_PILL[status] ?? BOOKING_PILL.expired}`}>
      Booking {status}
    </span>
  );
}

const KIND_ICON: Record<string, React.ElementType> = {
  assignment_new: ClipboardList,
  assignment_changed: ClipboardList,
  assignment_removed: UserX,
  assignment_completed: CheckCircle2,
  booking_rescheduled: CalendarClock,
  booking_cancelled: CalendarX2,
  booking_changed: CalendarClock,
  new_booking: UserPlus,
  customer_updated: Users,
  appointment_reminder: Clock,
  announcement: Megaphone,
  instruction: ClipboardList,
  schedule_reminder: CalendarClock,
  salary_paid: Wallet,
  salary_adjusted: Wallet,
  stock_received: Boxes,
  stock_low_stock: Boxes,
  stock_out_of_stock: Boxes,
  stock_expiring: Boxes,
  stock_expired: Boxes,
  stock_usage_reported: Boxes,
  stock_usage_reviewed: Boxes
};

export function NotificationItem({ n, onOpen, compact = false }: { n: StudioNotification; onOpen?: (n: StudioNotification) => void; compact?: boolean }) {
  const Icon = KIND_ICON[n.kind] ?? Bell;
  const unread = !n.readAt;
  return (
    <button
      type="button"
      onClick={() => onOpen?.(n)}
      className={`w-full text-left flex items-start gap-3 ${compact ? 'p-3' : 'p-4'} rounded-xl border transition-colors ${
        unread ? 'bg-[var(--gold)]/5 border-[var(--gold)]/30' : 'bg-[var(--surface)] border-[var(--border)]'
      } hover:border-[var(--gold)]/50`}
    >
      <span className={`mt-0.5 w-8 h-8 shrink-0 rounded-full flex items-center justify-center ${unread ? 'bg-[var(--gold)]/15 text-[var(--gold)]' : 'bg-[var(--card-subtle)] text-[var(--text-muted)]'}`}>
        <Icon className="w-4 h-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className={`text-sm ${unread ? 'font-bold' : 'font-semibold'} text-[var(--text)]`}>{n.title}</span>
          <span className="text-[10px] uppercase tracking-wider font-semibold text-[var(--text-muted)]">{NOTIFICATION_KIND_LABEL[n.kind] ?? n.kind}</span>
          {unread && <span className="w-2 h-2 rounded-full bg-[var(--gold)]" aria-label="Unread" />}
        </span>
        <span className={`block text-xs text-[var(--text-muted)] mt-0.5 ${compact ? 'line-clamp-2' : 'whitespace-pre-line'}`}>{n.body}</span>
        <span className="block text-[10px] text-[var(--text-muted)] mt-1">
          {timeAgo(n.createdAt)}
          {n.from ? ` · from ${n.from}` : ''}
        </span>
      </span>
    </button>
  );
}

export function EmptyState({ icon: Icon, title, hint }: { icon: React.ElementType; title: string; hint?: string }) {
  return (
    <div className="text-center py-10 px-4">
      <Icon className="w-8 h-8 mx-auto text-[var(--text-muted)] opacity-60" aria-hidden="true" />
      <p className="text-sm font-semibold text-[var(--text)] mt-2">{title}</p>
      {hint && <p className="text-xs text-[var(--text-muted)] mt-1 max-w-md mx-auto">{hint}</p>}
    </div>
  );
}
