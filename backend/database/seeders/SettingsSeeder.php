<?php

namespace Database\Seeders;

use App\Models\BlockedDate;
use App\Models\CapacityOverride;
use App\Models\CapacityRule;
use App\Models\SiteSetting;
use App\Services\DateRules;
use Illuminate\Database\Seeder;

/**
 * Site contact/payment settings, booking policies, and the capacity configuration
 * (limits, date overrides and blocked dates) the admin calendar started with.
 */
class SettingsSeeder extends Seeder
{
    use SeedData;

    public function run(): void
    {
        $site = $this->seedData('site_settings');
        unset($site['id']);
        foreach ($site as $key => $value) {
            SiteSetting::firstOrCreate(['key' => $key], ['value' => $value]);
        }
        SiteSetting::firstOrCreate(['key' => DateRules::POLICY_KEY], ['value' => DateRules::DEFAULT_POLICIES]);

        $capacity = $this->seedData('capacity_settings');
        if (! CapacityRule::find('default')) {
            CapacityRule::create([
                'id' => 'default',
                'default_per_day' => $capacity['defaultMaxEventsPerDay'],
                'morning_limit' => $capacity['defaultPeriodLimits']['morning'],
                'afternoon_limit' => $capacity['defaultPeriodLimits']['afternoon'],
                'evening_limit' => $capacity['defaultPeriodLimits']['evening'],
                'per_weekday' => array_map('intval', $capacity['weekdayLimits']),
                'service_limits' => $capacity['serviceLimits'],
                'expiration_hours' => $capacity['expirationHours'],
                'telegram_templates' => $capacity['telegramTemplates'],
            ]);

            foreach ($capacity['dateOverrides'] as $override) {
                CapacityOverride::create([
                    'date' => $override['date'],
                    'max_per_day' => $override['maxEvents'],
                    'note' => $override['notes'] ?? null,
                ]);
            }
            foreach ($capacity['blockedDates'] as $blocked) {
                BlockedDate::create([
                    'date' => $blocked['date'],
                    'reason' => $blocked['reason'],
                    'created_at' => $blocked['blockedAt'],
                    'updated_at' => $blocked['blockedAt'],
                ]);
            }
        }
    }
}
