import { useSyncExternalStore } from 'react';
import { apiRequest, hasAdminSession, notifyDataChanged, reportApiError } from '@/lib/api-client';
import { createApiStore } from '@/lib/stores/api-store';
import { Booking, getBookings, periodFromLabel } from '@/lib/storage';

// ==========================================
// 1. CAPACITY SETTINGS & TYPES
// ==========================================

export interface PeriodLimits {
  morning: number;
  afternoon: number;
  evening: number;
}

export interface DateOverride {
  date: string; // YYYY-MM-DD
  maxEvents: number;
  notes?: string;
}

export interface BlockedDate {
  date: string; // YYYY-MM-DD
  reason: string;
  blockedAt: string;
}

export interface CapacitySettings {
  defaultMaxEventsPerDay: number;
  defaultPeriodLimits: PeriodLimits;
  weekdayLimits: Record<number, number>; // 0 = Sun, 1 = Mon, ..., 6 = Sat
  dateOverrides: Record<string, DateOverride>; // Key: YYYY-MM-DD
  blockedDates: Record<string, BlockedDate>; // Key: YYYY-MM-DD
  serviceLimits: {
    photographyTeams: number;
    makeupArtists: number;
    studioSessions: number;
  };
  expirationHours: number; // e.g. 48 hours for unconfirmed pending bookings
  telegramTemplates: {
    en: string;
    om: string;
    am: string;
  };
}

export interface StaffMember {
  id: string;
  name: string;
  role: 'Lead Photographer' | 'Master Salon Artist' | 'Cinematographer & Drone' | 'Bridal Stylist' | 'Senior Assistant';
  phone: string;
}

export const STAFF_ROSTER: StaffMember[] = [
  { id: 'staff-1', name: 'Abebe Kebede', role: 'Lead Photographer', phone: '0911245892' },
  { id: 'staff-2', name: 'Meron Tadesse', role: 'Master Salon Artist', phone: '0914878007' },
  { id: 'staff-3', name: 'Dawit Bekele', role: 'Cinematographer & Drone', phone: '0988018016' },
  { id: 'staff-4', name: 'Sintayehu Girma', role: 'Bridal Stylist', phone: '0922894103' },
  { id: 'staff-5', name: 'Henok Fisseha', role: 'Lead Photographer', phone: '0930129845' }
];

/** Fallback before the server responds; date overrides and blocked dates come from the API. */
export const DEFAULT_CAPACITY_SETTINGS: CapacitySettings = {
  defaultMaxEventsPerDay: 3,
  defaultPeriodLimits: {
    morning: 1,
    afternoon: 1,
    evening: 1
  },
  weekdayLimits: {
    0: 3, // Sunday: 3 weddings
    1: 1, // Monday: 1 event
    2: 1, // Tuesday: 1 event
    3: 1, // Wednesday: 1 event
    4: 2, // Thursday: 2 events
    5: 3, // Friday: 3 events
    6: 4  // Saturday: 4 events (Peak)
  },
  dateOverrides: {},
  blockedDates: {},
  serviceLimits: {
    photographyTeams: 3,
    makeupArtists: 2,
    studioSessions: 2
  },
  expirationHours: 48,
  telegramTemplates: {
    en: 'Hello [Name], this is Hawi Pictures & Bridal Zone. Your booking [BookingCode] for [Package] on [Date] has been [Status]. Reason: [Reason]. You can book again on our website or call 0988018016.',
    om: 'Akkam [Name], kun Hawi Pictures & Bridal Zone irraayi. Qabannaan keessan [BookingCode] kan [Package] guyyaa [Date] [Status] ta\'eera. Sababni: [Reason]. Marsariitii keenya irra deebitanii qabachuu ykn bilbila 0988018016 fayyadamuu dandeessu.',
    am: 'ሰላም [Name]፣ ይህ ከሀዊ ፒክቸርስ እና ብራይዳል ዞን ነው። ለ[Package] የተያዘው የቦታ ማስያዣ ቁጥር [BookingCode] ለቀን [Date] [Status] ሆኗል። ምክንያት፦ [Reason]። በእኛ ድህረ ገጽ ላይ እንደገና መያዝ ወይም በ0988018016 መደወል ይችላሉ።'
  }
};

// ==========================================
// 2. SETTINGS STORE (GET /api/admin/capacity)
// ==========================================

const settingsStore = createApiStore<CapacitySettings>(DEFAULT_CAPACITY_SETTINGS, async () => {
  if (!hasAdminSession()) return DEFAULT_CAPACITY_SETTINGS;
  const data = await apiRequest<{ settings: CapacitySettings }>('/api/admin/capacity');
  return data.settings;
});

export const subscribeCapacitySettings = settingsStore.subscribe;
export const getCapacitySettings = settingsStore.getSnapshot;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Saves the edited settings. Only the parts that changed are sent, each as its
 * own action, so receptionists can block dates and edit templates while limit
 * changes remain owner-only on the server.
 */
export function saveCapacitySettings(settings: CapacitySettings): void {
  const prev = getCapacitySettings();
  const actions: Array<Record<string, unknown>> = [];

  if (
    prev.defaultMaxEventsPerDay !== settings.defaultMaxEventsPerDay ||
    !same(prev.defaultPeriodLimits, settings.defaultPeriodLimits) ||
    !same(prev.weekdayLimits, settings.weekdayLimits) ||
    !same(prev.serviceLimits, settings.serviceLimits) ||
    prev.expirationHours !== settings.expirationHours
  ) {
    actions.push({
      action: 'update_rules',
      defaultPerDay: settings.defaultMaxEventsPerDay,
      defaultPeriodLimits: settings.defaultPeriodLimits,
      perWeekday: settings.weekdayLimits,
      serviceLimits: settings.serviceLimits,
      expirationHours: settings.expirationHours
    });
  }
  if (!same(prev.telegramTemplates, settings.telegramTemplates)) {
    actions.push({ action: 'update_templates', telegramTemplates: settings.telegramTemplates });
  }
  for (const [date, o] of Object.entries(settings.dateOverrides)) {
    if (!same(prev.dateOverrides[date], o)) {
      actions.push({ action: 'set_override', date, maxPerDay: o.maxEvents, note: o.notes ?? null });
    }
  }
  for (const date of Object.keys(prev.dateOverrides)) {
    if (!settings.dateOverrides[date]) actions.push({ action: 'delete_override', date });
  }
  for (const [date, b] of Object.entries(settings.blockedDates)) {
    if (!prev.blockedDates[date] || prev.blockedDates[date].reason !== b.reason) {
      actions.push({ action: 'block_date', date, reason: b.reason });
    }
  }
  for (const date of Object.keys(prev.blockedDates)) {
    if (!settings.blockedDates[date]) actions.push({ action: 'unblock_date', date });
  }

  if (actions.length === 0) return;
  settingsStore.mutate(
    () => settings,
    async () => {
      let latest: CapacitySettings = settings;
      for (const body of actions) {
        latest = (await apiRequest<{ settings: CapacitySettings }>('/api/admin/capacity', { method: 'POST', body })).settings;
      }
      invalidateAvailability();
      return latest;
    },
    (saved) => saved
  );
}

// ==========================================
// 3. PUBLIC AVAILABILITY (GET /api/public/availability)
// ==========================================

interface ApiAvailabilityDay {
  date: string;
  bookedCount: number;
  maxCapacity: number;
  remainingSlots: number;
  isFull: boolean;
  isLimited: boolean;
  isAvailable: boolean;
  isBlocked: boolean;
  blockedReason: string | null;
  hasOverride: boolean;
  overrideNote: string | null;
  periodStats: DateCapacityResult['periodStats'];
}

const availability = new Map<string, Map<string, ApiAvailabilityDay>>();
const pendingMonths = new Set<string>();

function requestMonth(month: string): void {
  if (pendingMonths.has(month) || !/^\d{4}-\d{2}$/.test(month)) return;
  pendingMonths.add(month);
  apiRequest<{ days: ApiAvailabilityDay[] }>(`/api/public/availability?month=${month}`, { auth: false })
    .then((data) => {
      availability.set(month, new Map(data.days.map((d) => [d.date, d])));
      // New snapshot object so useCapacitySettings() subscribers re-render.
      settingsStore.set({ ...getCapacitySettings() });
    })
    .catch(reportApiError)
    .finally(() => pendingMonths.delete(month));
}

/** Drops cached availability (e.g. after a booking) so it is fetched again. */
export function invalidateAvailability(): void {
  const months = [...availability.keys()];
  availability.clear();
  months.forEach(requestMonth);
}

// ==========================================
// 4. CAPACITY EVALUATION LOGIC
// ==========================================

export interface DateCapacityResult {
  date: string;
  bookedCount: number;
  maxCapacity: number;
  remainingSlots: number;
  isFull: boolean;
  isLimited: boolean; // 1 slot remaining
  isAvailable: boolean;
  isBlocked: boolean;
  blockedReason?: string;
  hasOverride: boolean;
  overrideNote?: string;
  periodStats: {
    morning: { count: number; max: number; isFull: boolean };
    afternoon: { count: number; max: number; isFull: boolean };
    evening: { count: number; max: number; isFull: boolean };
  };
  activeBookings: Booking[];
}

/**
 * Checks whether a booking status consumes capacity.
 * Pending & Confirmed count towards limit.
 * Rejected, Cancelled, Expired RELEASE it.
 */
export function doesStatusConsumeCapacity(status: Booking['status']): boolean {
  return status === 'Pending' || status === 'Confirmed';
}

/**
 * Evaluates a date's capacity.
 *
 * With a bookings list (or a signed-in admin, whose bookings are loaded) it is
 * computed locally. Public visitors get the server's computed availability,
 * fetched per month; until it arrives the date is evaluated without bookings.
 */
export function getCapacityForDate(
  dateStr: string,
  bookingsList?: Booking[],
  settings?: CapacitySettings
): DateCapacityResult {
  const cfg = settings || getCapacitySettings();
  const cleanDate = dateStr.slice(0, 10);

  if (!bookingsList && !hasAdminSession()) {
    const day = availability.get(cleanDate.slice(0, 7))?.get(cleanDate);
    if (day) {
      return {
        date: day.date,
        bookedCount: day.bookedCount,
        maxCapacity: day.maxCapacity,
        remainingSlots: day.remainingSlots,
        isFull: day.isFull,
        isLimited: day.isLimited,
        isAvailable: day.isAvailable,
        isBlocked: day.isBlocked,
        blockedReason: day.blockedReason ?? undefined,
        hasOverride: day.hasOverride,
        overrideNote: day.overrideNote ?? undefined,
        periodStats: day.periodStats,
        activeBookings: []
      };
    }
    requestMonth(cleanDate.slice(0, 7));
    return evaluateLocally(cleanDate, [], cfg);
  }

  return evaluateLocally(cleanDate, bookingsList || getBookings(), cfg);
}

function evaluateLocally(cleanDate: string, allBookings: Booking[], cfg: CapacitySettings): DateCapacityResult {
  // Check if date is blocked
  const blockedInfo = cfg.blockedDates[cleanDate];
  const isBlocked = !!blockedInfo;
  const blockedReason = blockedInfo?.reason;

  // Determine max events for this date
  let maxCapacity = cfg.defaultMaxEventsPerDay;
  let hasOverride = false;
  let overrideNote: string | undefined;

  // 1. Check date override
  if (cfg.dateOverrides[cleanDate]) {
    maxCapacity = cfg.dateOverrides[cleanDate].maxEvents;
    hasOverride = true;
    overrideNote = cfg.dateOverrides[cleanDate].notes;
  } else {
    // 2. Fallback to weekday limit
    // Parse with noon time to avoid UTC day boundary shift
    const d = new Date(`${cleanDate}T12:00:00Z`);
    if (!isNaN(d.getTime()) && cfg.weekdayLimits[d.getUTCDay()] !== undefined) {
      maxCapacity = cfg.weekdayLimits[d.getUTCDay()];
    }
  }

  // Active bookings on this date that consume capacity
  const activeBookings = allBookings.filter(
    (b) => b.eventDate.slice(0, 10) === cleanDate && doesStatusConsumeCapacity(b.status)
  );

  const bookedCount = activeBookings.length;
  const remainingSlots = Math.max(0, maxCapacity - bookedCount);
  const isFull = isBlocked || bookedCount >= maxCapacity;
  const isLimited = !isFull && remainingSlots <= 1;
  const isAvailable = !isFull && !isLimited && !isBlocked;

  // Evaluate Period Limits (Morning, Afternoon, Evening); a full-day booking takes all three.
  const counts = { morning: 0, afternoon: 0, evening: 0 };
  for (const b of activeBookings) {
    const period = periodFromLabel(b.timeOfDay);
    if (period === 'full_day') {
      counts.morning++;
      counts.afternoon++;
      counts.evening++;
    } else {
      counts[period]++;
    }
  }

  const stat = (p: keyof PeriodLimits) => ({
    count: counts[p],
    max: cfg.defaultPeriodLimits[p],
    isFull: counts[p] >= cfg.defaultPeriodLimits[p] || isFull
  });

  return {
    date: cleanDate,
    bookedCount,
    maxCapacity,
    remainingSlots,
    isFull,
    isLimited,
    isAvailable,
    isBlocked,
    blockedReason,
    hasOverride,
    overrideNote,
    periodStats: { morning: stat('morning'), afternoon: stat('afternoon'), evening: stat('evening') },
    activeBookings
  };
}

// ==========================================
// 5. WAITLIST (POST /api/public/waitlist)
// ==========================================

export interface WaitlistRequest {
  fullName: string;
  phone: string;
  telegramUsername?: string;
  eventDate: string;
  timeOfDay?: string;
  packageId?: string;
  packageName?: string;
  notes?: string;
}

export async function joinWaitlist(entry: WaitlistRequest): Promise<void> {
  await apiRequest('/api/public/waitlist', {
    method: 'POST',
    auth: false,
    body: {
      name: entry.fullName,
      phone: entry.phone,
      desiredDate: entry.eventDate,
      telegramUsername: entry.telegramUsername,
      timeOfDay: entry.timeOfDay,
      packageId: entry.packageId,
      packageName: entry.packageName,
      notes: entry.notes
    }
  });
  notifyDataChanged();
}

// ==========================================
// 6. TELEGRAM FORMATTING & NOTIFICATION HELPERS
// ==========================================

export function validateTelegramUsername(username: string): { isValid: boolean; clean: string; error?: string } {
  const clean = username.trim().replace(/^@+/, '');
  if (!clean) {
    return { isValid: false, clean: '', error: 'Telegram username is required.' };
  }
  // 5 to 32 characters, letters, numbers and underscores, starts with a letter
  const regex = /^[a-zA-Z][a-zA-Z0-9_]{4,31}$/;
  if (!regex.test(clean)) {
    return {
      isValid: false,
      clean,
      error: 'Username must be 5-32 characters, start with a letter, and only use letters, numbers, and underscores.'
    };
  }
  return { isValid: true, clean };
}

export function formatTelegramMessage(
  template: string,
  booking: {
    fullName: string;
    bookingCode: string;
    packageName: string;
    eventDate: string;
    status: string;
  },
  reason?: string
): string {
  let msg = template;
  msg = msg.replace(/\[Name\]/g, booking.fullName);
  msg = msg.replace(/\[BookingCode\]/g, booking.bookingCode);
  msg = msg.replace(/\[Package\]/g, booking.packageName);
  msg = msg.replace(/\[Date\]/g, booking.eventDate);
  msg = msg.replace(/\[Status\]/g, (booking.status || '').toLowerCase());
  msg = msg.replace(/\[Reason\]/g, reason || 'Requested slot unavailable / payment unverified');
  return msg;
}

export function buildTelegramUrl(username: string, text: string): string {
  const cleanUser = username.trim().replace(/^@+/, '');
  const encodedText = encodeURIComponent(text);
  return `https://t.me/${cleanUser}?text=${encodedText}`;
}

// ==========================================
// 7. REACT HOOKS
// ==========================================

export function useCapacitySettings() {
  return useSyncExternalStore(subscribeCapacitySettings, getCapacitySettings, () => DEFAULT_CAPACITY_SETTINGS);
}
