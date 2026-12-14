import { apiRequest, apiRequestRaw, hasAdminSession, notifyDataChanged } from '@/lib/api-client';
import { createApiStore } from '@/lib/stores/api-store';
import type { BookingAssignmentInfo } from '@/lib/portal';

export interface NotificationStatus {
  notified: boolean;
  notifiedAt?: string;
  notifiedBy?: string;
  method?: 'telegram' | 'phone_call' | 'copied';
}

export interface Booking {
  id: string;
  bookingCode: string;
  fullName: string;
  phone: string;
  telegramUsername?: string | null;
  isPhoneOnly?: boolean;
  clientLanguage?: 'en' | 'om' | 'am';
  packageId: string;
  packageName: string;
  packagePrice: string;
  priceNumeric: number;
  depositRequired: string;
  eventDate: string; // YYYY-MM-DD
  timeOfDay: string;
  venue: string;
  notes: string;
  paymentScreenshot?: string;
  paymentMethod: string;
  status: 'Pending' | 'Confirmed' | 'Completed' | 'Rejected' | 'Cancelled' | 'Expired';
  rejectionReason?: string;
  cancellationReason?: string;
  assignedStaff?: string[]; // Staff names e.g. ["Abebe Kebede", "Meron Tadesse"]
  notificationStatus?: NotificationStatus;
  createdAt: string;
  adminNotes?: string;
  /** unpaid · deposit_submitted · deposit_paid · fully_paid · refunded (from the server). */
  paymentStatus?: string;
  /** Money received so far: verified deposits + balance payments − refunds (Birr). */
  amountReceived?: number;
  /** Submitted deposits not yet verified (Birr). */
  amountAwaiting?: number;
  /** morning · afternoon · evening · full_day */
  period?: string;
  city?: string;
  /** Camera men / makeup artists on this booking and how far each one got. */
  assignments?: BookingAssignmentInfo[];
}

/** Server snapshot / signed-out state: the admin booking list is never public. */
export const EMPTY_BOOKINGS: Booking[] = [];

// ------------------------------------------------------------------ mapping

export const PERIOD_LABELS: Record<string, string> = {
  full_day: 'Full Day (All Day & Evening)',
  morning: 'Morning (8:00 AM - 12:00 PM)',
  afternoon: 'Afternoon (1:00 PM - 5:00 PM)',
  evening: 'Evening Reception (5:00 PM - 11:00 PM)',
};

/** Maps a time-of-day label to an API period. Full-day labels mention "Evening", so check them first. */
export function periodFromLabel(label: string): 'morning' | 'afternoon' | 'evening' | 'full_day' {
  const l = (label || '').toLowerCase();
  if (!l || l.includes('full day') || l.includes('days')) return 'full_day';
  if (l.includes('morning')) return 'morning';
  if (l.includes('afternoon')) return 'afternoon';
  if (l.includes('evening')) return 'evening';
  return 'full_day';
}

interface ApiBooking {
  id: string;
  booking_code: string;
  customer_name: string;
  phone: string;
  telegram_username: string | null;
  phone_only: boolean;
  language: 'en' | 'om' | 'am';
  package_id: string;
  package_name_snapshot: string;
  package_price_snapshot: number;
  package_price_display: string | null;
  deposit_display: string | null;
  deposit_amount_snapshot: number | string | null;
  event_date: string;
  period: string;
  time_of_day: string | null;
  venue: string;
  notes: string | null;
  status: string;
  payment_method: string;
  payment_method_label: string | null;
  rejection_reason: string | null;
  cancellation_reason: string | null;
  assigned_staff_names: string[] | null;
  notified_at: string | null;
  notified_by: string | null;
  notification_method: NotificationStatus['method'] | null;
  admin_private_notes: string | null;
  screenshot_url: string | null;
  created_at: string;
  payment_status?: string;
  payments?: Array<{ kind: 'deposit' | 'balance' | 'refund'; amount: number | string; status: 'submitted' | 'verified' | 'rejected' }>;
  city?: string;
  assignments?: BookingAssignmentInfo[];
}

const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function bookingFromApi(b: ApiBooking): Booking {
  return {
    id: b.id,
    bookingCode: b.booking_code,
    fullName: b.customer_name,
    phone: b.phone,
    telegramUsername: b.telegram_username,
    isPhoneOnly: b.phone_only,
    clientLanguage: b.language,
    packageId: b.package_id,
    packageName: b.package_name_snapshot,
    packagePrice: b.package_price_display ?? `${Number(b.package_price_snapshot).toLocaleString('en-US')} Birr`,
    priceNumeric: Number(b.package_price_snapshot),
    depositRequired: b.deposit_display || `${Number(b.deposit_amount_snapshot ?? 0).toLocaleString('en-US')} Birr`,
    eventDate: b.event_date,
    timeOfDay: b.time_of_day ?? PERIOD_LABELS[b.period] ?? b.period,
    venue: b.venue,
    notes: b.notes ?? '',
    paymentScreenshot: b.screenshot_url ?? undefined,
    paymentMethod: b.payment_method_label ?? b.payment_method,
    status: capitalize(b.status) as Booking['status'],
    rejectionReason: b.rejection_reason ?? undefined,
    cancellationReason: b.cancellation_reason ?? undefined,
    assignedStaff: b.assigned_staff_names ?? [],
    notificationStatus: b.notified_at
      ? { notified: true, notifiedAt: b.notified_at, notifiedBy: b.notified_by ?? undefined, method: b.notification_method ?? undefined }
      : { notified: false },
    createdAt: b.created_at,
    adminNotes: b.admin_private_notes ?? undefined,
    paymentStatus: b.payment_status,
    amountReceived: (b.payments ?? [])
      .filter((p) => p.status === 'verified')
      .reduce((sum, p) => sum + (p.kind === 'refund' ? -Number(p.amount) : Number(p.amount)), 0),
    amountAwaiting: (b.payments ?? [])
      .filter((p) => p.status === 'submitted' && p.kind !== 'refund')
      .reduce((sum, p) => sum + Number(p.amount), 0),
    period: b.period,
    city: b.city,
    assignments: b.assignments ?? [],
  };
}

async function loadAllBookings(): Promise<Booking[]> {
  if (!hasAdminSession()) return EMPTY_BOOKINGS;
  const all: Booking[] = [];
  for (let page = 1; ; page++) {
    const res = await apiRequestRaw<{ data: ApiBooking[]; meta: { hasMore: boolean } }>(
      `/api/admin/bookings?limit=500&page=${page}`
    );
    all.push(...res.data.map(bookingFromApi));
    if (!res.meta.hasMore) return all;
  }
}

const store = createApiStore<Booking[]>(EMPTY_BOOKINGS, loadAllBookings);

const replaceBooking = (list: Booking[], updated: Booking) => list.map((b) => (b.id === updated.id ? updated : b));

/** PATCH /api/admin/bookings/{id} with an action; optimistic local update first. */
function patchBooking(id: string, body: Record<string, unknown>, optimistic: Partial<Booking>): Booking[] {
  store.mutate(
    (list) => list.map((b) => (b.id === id ? { ...b, ...optimistic } : b)),
    () => apiRequest<ApiBooking>(`/api/admin/bookings/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
    (saved, list) => replaceBooking(list, bookingFromApi(saved))
  );
  return store.getSnapshot();
}

// ------------------------------------------------------------- public API

export const subscribeBookings = store.subscribe;
/** Reloads bookings from the server (e.g. when a new-booking push arrives). */
export const refreshBookings = () => store.reload();
export const getBookings = store.getSnapshot;

export interface NewStudioBooking {
  fullName: string;
  /** International (+2519…) or local (09…) mobile number. */
  phone: string;
  telegramUsername?: string;
  packageId: string;
  eventDate: string; // Gregorian YYYY-MM-DD
  /** Payment provider code (cbe, telebirr, awash, abyssinia, dashen) or 'cash'. */
  paymentMethod: string;
  paymentMethodLabel: string;
  referenceNumber?: string;
  status: 'pending' | 'confirmed';
  /** Confirmed only: deposit actually received now (Birr; 0 = nothing yet). */
  depositPaid?: number;
  notes?: string;
  assignedStaff?: string[];
  /** Camera men / makeup artists (employee ids); a clash with another booking refuses the booking. */
  assignedEmployeeIds?: number[];
  language: 'en' | 'om' | 'am';
}

/**
 * Booking registered by the studio itself (walk-in or phone client) via
 * POST /api/admin/bookings. Studio bookings are not limited by the booking-day
 * limits. Resolves with the saved booking, already added to the list.
 */
export async function createStudioBooking(input: NewStudioBooking): Promise<Booking> {
  const saved = await apiRequest<ApiBooking>('/api/admin/bookings', {
    method: 'POST',
    body: {
      customerName: input.fullName,
      phone: input.phone,
      telegramUsername: input.telegramUsername || null,
      phoneOnly: !input.telegramUsername,
      packageId: input.packageId,
      eventDate: input.eventDate,
      period: 'full_day',
      timeOfDay: 'Full Day (All Day & Evening)',
      notes: input.notes || null,
      language: input.language,
      paymentMethod: input.paymentMethod,
      paymentMethodLabel: input.paymentMethodLabel,
      referenceNumber: input.referenceNumber || null,
      status: input.status,
      ...(input.status === 'confirmed' && input.depositPaid !== undefined ? { depositPaid: input.depositPaid } : {}),
      assignedStaff: input.assignedStaff?.length ? input.assignedStaff : null,
      assignedEmployeeIds: input.assignedEmployeeIds?.length ? input.assignedEmployeeIds : null,
    },
  });
  const booking = bookingFromApi(saved);
  store.set([booking, ...store.getSnapshot()]);
  notifyDataChanged();
  return booking;
}

/** Sets the booking's team (camera men / makeup artists). Rejects with the server's message on a clash. */
export async function assignBookingTeam(id: string, employeeIds: number[]): Promise<Booking> {
  const saved = await apiRequest<ApiBooking>(`/api/admin/bookings/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { action: 'assign_staff', employeeIds },
  });
  const booking = bookingFromApi(saved);
  store.set(replaceBooking(store.getSnapshot(), booking));
  notifyDataChanged();
  return booking;
}

/** Corrects venue, city, time of day or the client's requirements; the assigned team is told. */
export async function updateBookingDetails(
  id: string,
  details: { venue?: string; city?: string; timeOfDay?: string; notes?: string }
): Promise<Booking> {
  const saved = await apiRequest<ApiBooking>(`/api/admin/bookings/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { action: 'update_details', ...details },
  });
  const booking = bookingFromApi(saved);
  store.set(replaceBooking(store.getSnapshot(), booking));
  notifyDataChanged();
  return booking;
}

/**
 * Records money received for a booking (balance or any later payment) as a
 * verified payment. Resolves with the updated booking; Finance updates too.
 */
export async function recordBookingPayment(
  id: string,
  payment: { amount: number; method: string; referenceNumber?: string }
): Promise<Booking> {
  const saved = await apiRequest<ApiBooking>(`/api/admin/bookings/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { action: 'record_balance', amount: payment.amount, method: payment.method, referenceNumber: payment.referenceNumber || undefined },
  });
  const booking = bookingFromApi(saved);
  store.set(replaceBooking(store.getSnapshot(), booking));
  notifyDataChanged();
  return booking;
}

export interface UpdateBookingOptions {
  status?: Booking['status'];
  rejectionReason?: string;
  cancellationReason?: string;
  adminNotes?: string;
  assignedStaff?: string[];
  notificationStatus?: NotificationStatus;
  /** When cancelling: money given back to the client (recorded as a refund). */
  refundAmount?: number;
}

const STATUS_ACTIONS: Partial<Record<Booking['status'], string>> = {
  Confirmed: 'confirm',
  Rejected: 'reject',
  Cancelled: 'cancel',
  Completed: 'mark_completed',
};

export function updateBooking(id: string, updates: UpdateBookingOptions): Booking[] {
  const current = getBookings().find((b) => b.id === id);
  const optimistic: Partial<Booking> = { ...updates };

  if (updates.status && updates.status !== current?.status) {
    const action = STATUS_ACTIONS[updates.status];
    if (!action) throw new Error(`Status ${updates.status} cannot be set manually.`);
    const reason = updates.status === 'Rejected' ? updates.rejectionReason : updates.cancellationReason;
    return patchBooking(
      id,
      { action, reason, adminNotes: updates.adminNotes, ...(updates.refundAmount ? { refundAmount: updates.refundAmount } : {}) },
      optimistic
    );
  }
  if (updates.assignedStaff) {
    return patchBooking(id, { action: 'assign_staff', staffNames: updates.assignedStaff }, optimistic);
  }
  if (updates.adminNotes !== undefined) {
    return patchBooking(id, { action: 'admin_notes', notes: updates.adminNotes }, optimistic);
  }
  return getBookings();
}

export function updateBookingStatus(
  id: string,
  status: Booking['status'],
  adminNotes?: string,
  reason?: string
): Booking[] {
  const updates: UpdateBookingOptions = {
    status,
    ...(adminNotes !== undefined ? { adminNotes } : {})
  };
  if (status === 'Rejected') {
    updates.rejectionReason = reason;
    updates.notificationStatus = { notified: false };
  } else if (status === 'Cancelled') {
    updates.cancellationReason = reason;
    updates.notificationStatus = { notified: false };
  }
  return updateBooking(id, updates);
}

export function markBookingNotified(
  id: string,
  adminName: string = 'Studio Admin',
  method: 'telegram' | 'phone_call' | 'copied' = 'telegram'
): Booking[] {
  return patchBooking(
    id,
    { action: 'mark_notified', notifiedBy: adminName, method },
    { notificationStatus: { notified: true, notifiedAt: new Date().toISOString(), notifiedBy: adminName, method } }
  );
}

export function assignStaffToBooking(id: string, staff: string[]): Booking[] {
  return updateBooking(id, { assignedStaff: staff });
}

export function deleteBooking(id: string): Booking[] {
  store.mutate(
    (list) => list.filter((b) => b.id !== id),
    () => apiRequest(`/api/admin/bookings/${encodeURIComponent(id)}`, { method: 'DELETE' })
  );
  return store.getSnapshot();
}

/** Replaces all bookings with the demo set (server must run with HAWI_DEMO_MODE=true). */

/** Expires stale pending holds on the server; resolves with the number expired. */
export async function expireStaleBookings(): Promise<number> {
  const result = await apiRequest<{ expiredCount: number }>('/api/admin/bookings/expire', { method: 'POST' });
  if (result.expiredCount > 0) {
    await store.reload();
    notifyDataChanged();
  }
  return result.expiredCount;
}
