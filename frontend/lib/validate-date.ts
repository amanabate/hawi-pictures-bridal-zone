/**
 * Date validation utilities for booking system
 */

import { isDateInPast, isValidDateFormat, getMinimumBookableDate } from './server-date';

export type DateValidationErrorCode = 
  | 'DATE_IN_PAST' 
  | 'TOO_SOON' 
  | 'INVALID_FORMAT';

export interface DateValidationError {
  code: DateValidationErrorCode;
  message: string;
}

export interface DateValidationResult {
  isValid: boolean;
  error?: DateValidationError;
}

/**
 * Validate a booking date against server rules
 * @param dateStr - Date in YYYY-MM-DD format
 * @param minDaysAhead - Minimum advance notice days (from settings)
 */
export function validateBookingDate(
  dateStr: string,
  minDaysAhead: number = 0
): DateValidationResult {
  // Check format
  if (!isValidDateFormat(dateStr)) {
    return {
      isValid: false,
      error: {
        code: 'INVALID_FORMAT',
        message: 'Date must be in YYYY-MM-DD format'
      }
    };
  }

  // Check if past
  if (isDateInPast(dateStr)) {
    return {
      isValid: false,
      error: {
        code: 'DATE_IN_PAST',
        message: 'This date has passed. Please choose a future date.'
      }
    };
  }

  // Check minimum days ahead
  if (minDaysAhead > 0) {
    const minDate = getMinimumBookableDate(minDaysAhead);
    if (dateStr < minDate) {
      return {
        isValid: false,
        error: {
          code: 'TOO_SOON',
          message: `Bookings require at least ${minDaysAhead} day${minDaysAhead > 1 ? 's' : ''} advance notice.`
        }
      };
    }
  }

  return { isValid: true };
}

/**
 * Validate reschedule date (includes past check)
 */
export function validateRescheduleDate(dateStr: string): DateValidationResult {
  return validateBookingDate(dateStr, 0); // No minimum days for reschedule, just not past
}

/**
 * Validate owner override date (can override capacity but not past dates)
 */
export function validateOwnerOverrideDate(dateStr: string): DateValidationResult {
  // Owner can only override capacity, not time
  if (!isValidDateFormat(dateStr)) {
    return {
      isValid: false,
      error: {
        code: 'INVALID_FORMAT',
        message: 'Date must be in YYYY-MM-DD format'
      }
    };
  }

  if (isDateInPast(dateStr)) {
    return {
      isValid: false,
      error: {
        code: 'DATE_IN_PAST',
        message: 'Owner override cannot book past dates. Please choose today or a future date.'
      }
    };
  }

  return { isValid: true };
}
