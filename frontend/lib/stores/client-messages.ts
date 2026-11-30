import { translations } from '@/locales';
import { formatPhone, getPrimaryPhone } from '@/lib/studio-contact';

/**
 * Client messages the studio sends from the admin dashboard (Telegram), and the
 * staff roster used when assigning bookings.
 */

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

/**
 * Message sent to a client when a booking's status changes, per client language.
 * Placeholders: [Name], [BookingCode], [Package], [Date], [Status], [Reason], [Phone].
 */
export const TELEGRAM_TEMPLATES: Record<'en' | 'om' | 'am', string> = {
  en: 'Hello [Name], this is Hawi Pictures & Bridal Zone. Your booking [BookingCode] for [Package] on [Date] has been [Status]. Reason: [Reason]. You can book again on our website or call [Phone].',
  om: 'Akkam [Name], kun Hawi Pictures & Bridal Zone irraayi. Qabannaan keessan [BookingCode] kan [Package] guyyaa [Date] [Status] ta\'eera. Sababni: [Reason]. Marsariitii keenya irra deebitanii qabachuu ykn bilbila [Phone] fayyadamuu dandeessu.',
  am: 'ሰላም [Name]፣ ይህ ከሀዊ ፒክቸርስ እና ብራይዳል ዞን ነው። ለ[Package] የተያዘው የቦታ ማስያዣ ቁጥር [BookingCode] ለቀን [Date] [Status] ሆኗል። ምክንያት፦ [Reason]። በእኛ ድህረ ገጽ ላይ እንደገና መያዝ ወይም በ[Phone] መደወል ይችላሉ።'
};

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
  msg = msg.replace(/\[Phone\]/g, formatPhone(getPrimaryPhone()));
  return msg;
}

export function buildTelegramUrl(username: string, text: string): string {
  const cleanUser = username.trim().replace(/^@+/, '');
  const encodedText = encodeURIComponent(text);
  return `https://t.me/${cleanUser}?text=${encodedText}`;
}

/** "Your booking is confirmed" message in the client's language (locales: telegram.confirmedTemplate). */
export function formatConfirmedMessage(
  lang: 'en' | 'om' | 'am',
  booking: { fullName: string; bookingCode: string; packageName: string; eventDate: string; timeOfDay: string }
): string {
  const template = (translations[lang] ?? translations.en).telegram.confirmedTemplate;
  const values: Record<string, string> = {
    name: booking.fullName,
    code: booking.bookingCode,
    package: booking.packageName,
    date: booking.eventDate,
    // "Afternoon (1:00 PM - 5:00 PM)" → "Afternoon"; the template already wraps it in brackets.
    period: booking.timeOfDay.replace(/\s*\(.*\)\s*$/, ''),
    phone: formatPhone(getPrimaryPhone()),
  };
  return template.replace(/\{(\w+)\}/g, (match, key) => values[key] ?? match);
}
