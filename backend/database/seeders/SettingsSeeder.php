<?php

namespace Database\Seeders;

use App\Models\SiteSetting;
use App\Services\DateRules;
use Illuminate\Database\Seeder;

/**
 * Site contact/payment settings and booking policies.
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
    }
}
