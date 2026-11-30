/**
 * Ethiopian (EC) ⇄ Gregorian (GC) date conversion through Julian Day Numbers.
 *
 * Ethiopian year: 12 months of 30 days + Pagume (13th month) of 5 days, or 6
 * in a leap year (EC year % 4 === 3, the year before a Gregorian leap year).
 * New year (Meskerem 1) falls on 11 September, or 12 September before a
 * Gregorian leap year. Amete Mihret epoch offset: JDN 1723856.
 *
 * All dates in the app are stored as Gregorian ISO strings (YYYY-MM-DD); EC is
 * only a way of showing and picking them.
 */

const ETHIOPIC_EPOCH = 1723856;

export interface EthiopianDate {
  year: number;
  month: number; // 1..13
  day: number; // 1..30 (1..5/6 in Pagume)
}

function gregorianToJdn(y: number, m: number, d: number): number {
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
}

function jdnToGregorian(jdn: number): { y: number; m: number; d: number } {
  const a = jdn + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor((146097 * b) / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  return {
    d: e - Math.floor((153 * m + 2) / 5) + 1,
    m: m + 3 - 12 * Math.floor(m / 10),
    y: 100 * b + d - 4800 + Math.floor(m / 10),
  };
}

function ethiopianToJdn(year: number, month: number, day: number): number {
  return ETHIOPIC_EPOCH + 365 + 365 * (year - 1) + Math.floor(year / 4) + 30 * month + day - 31;
}

function jdnToEthiopian(jdn: number): EthiopianDate {
  const r = (((jdn - ETHIOPIC_EPOCH) % 1461) + 1461) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  return {
    year: 4 * Math.floor((jdn - ETHIOPIC_EPOCH) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460),
    month: Math.floor(n / 30) + 1,
    day: (n % 30) + 1,
  };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "2026-11-30" → { year: 2019, month: 3, day: 21 } (Hidar 21, 2019). */
export function toEthiopian(iso: string): EthiopianDate {
  const [y, m, d] = iso.split('-').map(Number);
  return jdnToEthiopian(gregorianToJdn(y, m, d));
}

/** { 2019, 3, 21 } → "2026-11-30". */
export function fromEthiopian(year: number, month: number, day: number): string {
  const { y, m, d } = jdnToGregorian(ethiopianToJdn(year, month, day));
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function isEthiopianLeapYear(year: number): boolean {
  return year % 4 === 3;
}

export function daysInEthiopianMonth(year: number, month: number): number {
  if (month < 13) return 30;
  return isEthiopianLeapYear(year) ? 6 : 5;
}

/** Month after/before an EC month (13 months a year). */
export function shiftEthiopianMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 13 + (month - 1) + delta;
  return { year: Math.floor(index / 13), month: (index % 13) + 1 };
}

const MONTHS = {
  en: ['Meskerem', 'Tikimt', 'Hidar', 'Tahsas', 'Tir', 'Yekatit', 'Megabit', 'Miyazya', 'Ginbot', 'Sene', 'Hamle', 'Nehase', 'Pagume'],
  am: ['መስከረም', 'ጥቅምት', 'ኅዳር', 'ታኅሣሥ', 'ጥር', 'የካቲት', 'መጋቢት', 'ሚያዝያ', 'ግንቦት', 'ሰኔ', 'ሐምሌ', 'ነሐሴ', 'ጳጉሜ'],
  om: ['Fulbaana', 'Onkoloolessa', 'Sadaasa', 'Muddee', 'Amajjii', 'Guraandhala', 'Bitootessa', 'Ebla', 'Caamsaa', 'Waxabajjii', 'Adoolessa', 'Hagayya', 'Qaammee'],
} as const;

export type CalendarLanguage = keyof typeof MONTHS;

export function ethiopianMonthName(month: number, lang: CalendarLanguage = 'en'): string {
  return (MONTHS[lang] ?? MONTHS.en)[month - 1];
}

/** Era suffix shown after EC years. */
export function ethiopianEraSuffix(lang: CalendarLanguage = 'en'): string {
  return lang === 'am' ? 'ዓ.ም.' : 'EC';
}

/** "Hidar 21, 2019 EC" / "ኅዳር 21, 2019 ዓ.ም." */
export function formatEthiopian(iso: string, lang: CalendarLanguage = 'en'): string {
  const e = toEthiopian(iso);
  return `${ethiopianMonthName(e.month, lang)} ${e.day}, ${e.year} ${ethiopianEraSuffix(lang)}`;
}
