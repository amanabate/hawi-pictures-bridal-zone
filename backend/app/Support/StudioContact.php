<?php

namespace App\Support;

use App\Models\SiteSetting;

/**
 * The studio's public phone lines and the accounts customers pay deposits
 * into. Stored in site_settings and edited by the owner in the dashboard;
 * the defaults apply until the first save.
 */
final class StudioContact
{
    public const PHONES_KEY = 'contact_phones';

    public const ACCOUNTS_KEY = 'deposit_accounts';

    /** Payment providers an account can belong to (codes match bookings.payment_method). */
    public const PROVIDERS = ['telebirr', 'cbe', 'abyssinia', 'awash', 'dashen'];

    public const DEFAULT_PHONES = [
        ['label' => 'Studio & Bookings', 'number' => '0988018016'],
        ['label' => 'Bridal Salon & Gowns', 'number' => '0914878007'],
    ];

    public const DEFAULT_ACCOUNTS = [
        ['provider' => 'cbe', 'accountName' => 'Hawi Pictures & Bridal Zone', 'accountNumber' => '1000123456789'],
        ['provider' => 'telebirr', 'accountName' => 'Hawi Pictures / Hawi Habtamu', 'accountNumber' => '0988018016'],
        ['provider' => 'awash', 'accountName' => 'Hawi Pictures & Bridal Zone', 'accountNumber' => '01304567890100'],
        ['provider' => 'abyssinia', 'accountName' => 'Hawi Pictures', 'accountNumber' => '89102345'],
    ];

    /** @return list<array{label: string, number: string}> */
    public static function phones(): array
    {
        return SiteSetting::get(self::PHONES_KEY) ?: self::DEFAULT_PHONES;
    }

    /** @return list<array{provider: string, accountName: string, accountNumber: string}> */
    public static function accounts(): array
    {
        return SiteSetting::get(self::ACCOUNTS_KEY) ?: self::DEFAULT_ACCOUNTS;
    }

    /** Normalise +2519.../+25111... and spacing to a 10-digit local number (09…, 07…, 011…). */
    public static function normalisePhone(string $raw): ?string
    {
        $digits = preg_replace('/[\s\-().]/', '', $raw);
        if (str_starts_with($digits, '+251')) {
            $digits = '0'.substr($digits, 4);
        } elseif (str_starts_with($digits, '251') && strlen($digits) === 12) {
            $digits = '0'.substr($digits, 3);
        }

        return preg_match('/^0\d{9}$/', $digits) ? $digits : null;
    }
}
