<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $this->call([
            AdminUserSeeder::class,
            CatalogSeeder::class,
            SettingsSeeder::class,
            ReviewSeeder::class,
        ]);

        // Sample bookings/waitlist only for local development or demo installs.
        if (app()->environment('local', 'testing') || config('hawi.demo_mode')) {
            $this->call(DemoDataSeeder::class);
        }
    }
}
