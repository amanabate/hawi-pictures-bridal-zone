/**
 * Employee portals and the front desk: notifications, own assignments, own salary,
 * customers and assignment tracking. Every figure comes from the server.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest, apiRequestRaw, DATA_CHANGED_EVENT, hasAdminSession } from '@/lib/api-client';
import type { EmployeeRole, SalaryFigures, SalaryStatus, SalaryTransaction } from '@/lib/employees';

export type AssignmentStatus = 'pending' | 'in_progress' | 'completed';
export type BookingStatus = 'pending' | 'confirmed' | 'completed' | 'rejected' | 'cancelled' | 'expired';

export const ASSIGNMENT_LABEL: Record<AssignmentStatus, string> = { pending: 'Pending', in_progress: 'In progress', completed: 'Completed' };
export const PERIOD_SHORT: Record<string, string> = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening', full_day: 'Full day' };

// ------------------------------------------------------------------ notifications

export interface StudioNotification {
  id: string;
  kind: string;
  title: string;
  body: string;
  bookingId: string | null;
  bookingCode: string | null;
  from: string | null;
  createdAt: string;
  readAt: string | null;
}

export const NOTIFICATION_KIND_LABEL: Record<string, string> = {
  assignment_new: 'New assignment',
  assignment_changed: 'Assignment change',
  assignment_removed: 'Assignment change',
  assignment_completed: 'Work completed',
  booking_rescheduled: 'Date change',
  booking_cancelled: 'Cancellation',
  booking_changed: 'Booking change',
  new_booking: 'New booking',
  customer_updated: 'Customer update',
  appointment_reminder: 'Reminder',
  announcement: 'Announcement',
  instruction: 'Work instruction',
  schedule_reminder: 'Schedule reminder',
  salary_paid: 'Salary',
  salary_adjusted: 'Salary',
  stock_received: 'Stock received',
  stock_low_stock: 'Low stock',
  stock_out_of_stock: 'Out of stock',
  stock_expiring: 'Expiring',
  stock_expired: 'Expired',
  stock_usage_reported: 'Stock usage',
  stock_usage_reviewed: 'Stock usage'
};

export const notificationsApi = {
  list: (page = 1, unread = false) =>
    apiRequestRaw<{ data: StudioNotification[]; meta: { page: number; total: number; hasMore: boolean; unread: number } }>(
      `/api/admin/notifications?page=${page}${unread ? '&unread=true' : ''}`
    ),
  unreadCount: () => apiRequest<{ unread: number }>('/api/admin/notifications/unread-count'),
  read: (id: string) => apiRequest<StudioNotification>(`/api/admin/notifications/${id}/read`, { method: 'POST' }),
  readAll: () => apiRequest<{ unread: number }>('/api/admin/notifications/read-all', { method: 'POST' }),
  announce: (body: { title: string; message: string; category: string; audience: string; roles?: EmployeeRole[]; employeeIds?: number[] }) =>
    apiRequest<{ sent: number }>('/api/admin/announcements', { method: 'POST', body })
};

export const UNREAD_CHANGED_EVENT = 'hawi:unread-changed';
/** Fired with the newest notification when one arrives while the page is open (detail: StudioNotification). */
export const NEW_NOTIFICATION_EVENT = 'hawi:new-notification';

/**
 * Unread badge. Checks every 20 s, when the window regains focus, when a page marks notifications read,
 * and at once when a push alert reaches this device. When the count goes up, the newest notification is
 * announced with NEW_NOTIFICATION_EVENT (pages show it and refresh what it is about).
 */
export function useUnreadNotifications(enabled = true) {
  const [unread, setUnread] = useState(0);
  const last = useRef<number | null>(null);
  const refresh = useCallback(() => {
    if (!enabled || !hasAdminSession()) return;
    notificationsApi.unreadCount().then((d) => {
      const before = last.current;
      last.current = d.unread;
      setUnread(d.unread);
      if (before !== null && d.unread > before) {
        notificationsApi.list(1, true).then((r) => {
          if (r.data[0]) window.dispatchEvent(new CustomEvent(NEW_NOTIFICATION_EVENT, { detail: r.data[0] }));
        }).catch(() => undefined);
      }
    }).catch(() => undefined);
  }, [enabled]);
  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, 20_000);
    const onPush = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type === 'HAWI_PUSH') refresh();
    };
    window.addEventListener(UNREAD_CHANGED_EVENT, refresh);
    window.addEventListener(DATA_CHANGED_EVENT, refresh);
    window.addEventListener('focus', refresh);
    if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', onPush);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(UNREAD_CHANGED_EVENT, refresh);
      window.removeEventListener(DATA_CHANGED_EVENT, refresh);
      window.removeEventListener('focus', refresh);
      if ('serviceWorker' in navigator) navigator.serviceWorker.removeEventListener('message', onPush);
    };
  }, [refresh]);
  return unread;
}

export const announceUnreadChanged = () => window.dispatchEvent(new Event(UNREAD_CHANGED_EVENT));

// ------------------------------------------------------------------ own work

export interface MyAssignment {
  id: number;
  role: 'camera_man' | 'makeup_artist';
  status: AssignmentStatus;
  assignedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  completedBy: string | null;
  completionNote: string | null;
  booking: {
    id: string;
    bookingCode: string;
    status: BookingStatus;
    customerName: string;
    phone: string;
    telegramUsername: string | null;
    packageName: string;
    eventDate: string;
    period: string;
    timeOfDay: string | null;
    venue: string;
    city: string;
    requirements: string | null;
    team: Array<{ name: string | null; roleLabel: string; status: AssignmentStatus }>;
  };
}

export interface EmployeeInfo {
  id: number;
  employeeCode: string;
  fullName: string;
  role: EmployeeRole;
  roleLabel: string;
  phone: string;
  email: string | null;
  status: string;
  startDate: string;
}

export interface DeskBookingBrief {
  id: string;
  bookingCode: string;
  customerName: string;
  phone: string;
  packageName: string;
  eventDate: string;
  period: string;
  timeOfDay: string | null;
  status: BookingStatus;
  team: string[];
}

export interface MyDashboard {
  employee: EmployeeInfo | null;
  recentNotifications: StudioNotification[];
  unreadNotifications: number;
  salary: (Partial<SalaryFigures> & { month: string; baseSalary: number | null; paid: number; remaining: number | null; status: SalaryStatus }) | null;
  work?: { total: number; customers: number; pending: number; inProgress: number; completed: number; cancelled: number; upcoming: MyAssignment[] };
  instructions?: StudioNotification[];
  desk?: {
    totalCustomers: number;
    todaysBookings: DeskBookingBrief[];
    upcoming: DeskBookingBrief[];
    upcomingCount: number;
    pending: number;
    confirmed: number;
    recentCustomers: Array<{ id: number; fullName: string; phone: string; bookings: number; createdAt: string }>;
    payments: { awaitingVerificationCount: number; awaitingVerificationAmount: number; balancesDueCount: number; balancesDueAmount: number; recordedToday: number };
  };
}

export interface MySalary {
  month: string;
  currentMonth: string;
  monthlySalary: number | null;
  employee: { id: number; employeeCode: string; fullName: string; roleLabel: string };
  record: (SalaryFigures & { salaryMonthId: number }) | null;
  transactions: SalaryTransaction[];
  outstandingMonths: Array<SalaryFigures & { month: string }>;
  totalOutstanding: number;
  history: Array<SalaryFigures & { month: string }>;
}

export const meApi = {
  dashboard: () => apiRequest<MyDashboard>('/api/admin/me/dashboard'),
  assignments: (status = 'all') => apiRequest<MyAssignment[]>(`/api/admin/me/assignments?status=${status}`),
  progress: (id: number, status: 'in_progress' | 'completed', note?: string) =>
    apiRequest<MyAssignment>(`/api/admin/me/assignments/${id}`, { method: 'PATCH', body: { status, note: note || null } }),
  salary: (month?: string) => apiRequest<MySalary | null>(`/api/admin/me/salary${month ? `?month=${month}` : ''}`)
};

// ------------------------------------------------------------------ front desk

export interface CustomerRow {
  id: number;
  fullName: string;
  phone: string;
  telegramUsername: string | null;
  email: string | null;
  notes: string | null;
  bookingsCount: number;
  lastEventDate: string | null;
  createdAt: string | null;
}

export interface CustomerDetail extends CustomerRow {
  bookings: Array<{
    id: string;
    bookingCode: string;
    packageName: string;
    eventDate: string;
    period: string;
    timeOfDay: string | null;
    venue: string;
    status: BookingStatus;
    paymentStatus: string;
    price: number;
    received: number;
    remaining: number;
    team: Array<{ name: string | null; role: string; status: AssignmentStatus }>;
  }>;
}

export const customersApi = {
  list: (params: URLSearchParams) =>
    apiRequestRaw<{ data: CustomerRow[]; meta: { page: number; perPage: number; total: number; lastPage: number } }>(`/api/admin/customers?${params}`),
  get: (id: number) => apiRequest<CustomerDetail>(`/api/admin/customers/${id}`),
  create: (body: Record<string, unknown>) => apiRequest<CustomerDetail>('/api/admin/customers', { method: 'POST', body }),
  update: (id: number, body: Record<string, unknown>) => apiRequest<CustomerDetail>(`/api/admin/customers/${id}`, { method: 'PATCH', body })
};

export interface BookingAssignmentInfo {
  id: number;
  employeeId: number;
  employeeName: string | null;
  employeeCode: string | null;
  role: 'camera_man' | 'makeup_artist';
  roleLabel: string;
  status: AssignmentStatus;
  assignedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  completedBy: string | null;
  completionNote: string | null;
}

export interface AssignmentTrackingRow extends BookingAssignmentInfo {
  booking: { id: string; bookingCode: string; customerName: string; phone: string; packageName: string; eventDate: string; period: string; status: BookingStatus };
}

export interface AssignmentTracking {
  data: AssignmentTrackingRow[];
  meta: { page: number; total: number; hasMore: boolean };
  summary: { pending: number; inProgress: number; completed: number; completedThisMonth: number; unassignedUpcoming: number };
  employees: Array<{ employeeId: number; fullName: string; roleLabel: string; status: string; pending: number; inProgress: number; completed: number; lastCompletedAt: string | null }>;
}

export const assignmentsApi = {
  list: (params: URLSearchParams) => apiRequestRaw<AssignmentTracking>(`/api/admin/assignments?${params}`)
};

export interface DirectoryEntry {
  id: number;
  name: string;
  role: EmployeeRole;
  roleLabel: string;
  assignable: boolean;
  busyWith: string[];
}

/** Camera men and makeup artists, with who is busy at that booking's date/time. */
export function useAssignableTeam(query: { bookingId?: string; date?: string; period?: string }) {
  const [team, setTeam] = useState<DirectoryEntry[] | null>(null);
  const key = `${query.bookingId ?? ''}|${query.date ?? ''}|${query.period ?? ''}`;
  useEffect(() => {
    let alive = true;
    const params = new URLSearchParams();
    if (query.bookingId) params.set('bookingId', query.bookingId);
    else if (query.date) {
      params.set('date', query.date);
      if (query.period) params.set('period', query.period);
    }
    apiRequest<DirectoryEntry[]>(`/api/admin/employees/directory?${params}`)
      .then((d) => alive && setTeam(d.filter((e) => e.assignable)))
      .catch(() => alive && setTeam([]));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return team;
}

export const staffPermissionsApi = {
  get: () => apiRequest<{ receptionist_can_record_payments: boolean; canRecordPayments: boolean }>('/api/admin/staff-permissions'),
  update: (receptionistCanRecordPayments: boolean) =>
    apiRequest<{ receptionist_can_record_payments: boolean; canRecordPayments: boolean }>('/api/admin/staff-permissions', {
      method: 'PUT',
      body: { receptionist_can_record_payments: receptionistCanRecordPayments }
    })
};

/** Whether this login may record customer payments (owner always; receptionist when the owner allows). */
export function useCanRecordPayments(enabled: boolean) {
  const [can, setCan] = useState<boolean | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const load = () => staffPermissionsApi.get().then((p) => setCan(p.canRecordPayments)).catch(() => setCan(false));
    void load();
    window.addEventListener(DATA_CHANGED_EVENT, load);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, load);
  }, [enabled]);
  return can;
}

export const timeAgo = (iso: string | null) => {
  if (!iso) return '';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const eventDateLabel = (ymd: string) =>
  new Date(`${ymd}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
