<?php

namespace App\Support;

use App\Models\SiteSetting;

/**
 * Stock alert settings (owner or stock manager can change them), read once per request.
 *  - low_stock_threshold: a product is "low" when 0 < quantity ≤ this number (0 turns low-stock alerts off).
 *  - expiry_alert_days: warn this many days before a batch expires.
 */
class StockSettings
{
    public const LOW_KEY = 'stock_low_threshold';

    public const LOW_DEFAULT = 5;

    public const EXPIRY_KEY = 'stock_expiry_alert_days';

    public const EXPIRY_DEFAULT = 30;

    private ?float $low = null;

    public function lowStockThreshold(): float
    {
        return $this->low ??= max(0, (float) SiteSetting::get(self::LOW_KEY, self::LOW_DEFAULT));
    }

    public function expiryAlertDays(): int
    {
        return max(1, (int) SiteSetting::get(self::EXPIRY_KEY, self::EXPIRY_DEFAULT));
    }

    public function forget(): void
    {
        $this->low = null;
    }
}
