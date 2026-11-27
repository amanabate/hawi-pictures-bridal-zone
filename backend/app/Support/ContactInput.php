<?php

namespace App\Support;

use App\Exceptions\ApiException;

/**
 * Normalisation and validation for Ethiopian phone numbers and Telegram usernames.
 */
final class ContactInput
{
    /** Normalise +2519.../2519... to 09xxxxxxxx; throws when not a valid Ethiopian mobile. */
    public static function phone(?string $raw): string
    {
        $phone = preg_replace('/[\s-]/', '', (string) $raw);
        if (str_starts_with($phone, '+2519')) {
            $phone = '09'.substr($phone, 5);
        } elseif (str_starts_with($phone, '2519')) {
            $phone = '09'.substr($phone, 4);
        }

        if (! preg_match('/^09\d{8}$/', $phone)) {
            throw new ApiException(
                'INVALID_PHONE',
                'Phone number must be a valid Ethiopian mobile number (09xxxxxxxx).',
                400,
                'validation.phone_invalid'
            );
        }

        return $phone;
    }

    /** Strip leading "@" and validate; returns null for empty input. */
    public static function telegram(?string $raw): ?string
    {
        $username = ltrim(trim((string) $raw), '@');
        if ($username === '') {
            return null;
        }

        if (! preg_match('/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/', $username)) {
            throw new ApiException(
                'INVALID_TELEGRAM',
                'Telegram username must be 5 to 32 characters, start with a letter, and contain only letters, numbers, and underscores.',
                400,
                'validation.telegram_invalid'
            );
        }

        return $username;
    }
}
