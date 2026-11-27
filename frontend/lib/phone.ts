/**
 * Ethiopian mobile numbers as entered in the booking form. "+251" is shown as a
 * fixed prefix; the customer types either the 9 digits after it (912 345 678)
 * or the local form with the leading zero (0912 345 678).
 */

export const ETHIOPIA_COUNTRY_CODE = '+251';

/**
 * Cleans typed or pasted input: digits only, a pasted +251/251 prefix removed,
 * and capped at 10 digits for the 09... form or 9 digits for the 9... form, so
 * extra digits cannot be entered.
 */
export function toLocalMobileDigits(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('251')) digits = digits.slice(3);
  return digits.slice(0, digits.startsWith('0') ? 10 : 9);
}

/** 09 + 8 digits (10 total) or 9 + 8 digits (9 total). */
export function isValidLocalMobile(localDigits: string): boolean {
  return /^0?9\d{8}$/.test(localDigits);
}

/** Full international number sent to the API, e.g. +251912345678. */
export function toInternationalMobile(localDigits: string): string {
  return `${ETHIOPIA_COUNTRY_CODE}${localDigits.replace(/^0/, '')}`;
}
