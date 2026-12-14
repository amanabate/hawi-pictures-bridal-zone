<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Str;

/**
 * Studio accounts. Passwords come from ADMIN_OWNER_PASSWORD / ADMIN_RECEPTIONIST_PASSWORD.
 * 
 * LOCAL DEVELOPMENT (APP_ENV=local): Uses default test passwords for convenience
 * PRODUCTION: Uses env passwords or generates secure random ones (printed once)
 * 
 * ⚠️ SECURITY: Default passwords are for LOCAL TESTING ONLY
 *             Always set strong passwords in .env for production deployments
 */
class AdminUserSeeder extends Seeder
{
    public function run(): void
    {
        $accounts = [
            ['username' => 'admin', 'email' => 'admin@hawipictures.com', 'phone' => '0988018016', 'role' => User::ROLE_OWNER,
                'name' => 'Hawi Habtamu (Owner & Lead Photographer)', 'env' => 'ADMIN_OWNER_PASSWORD', 'demo' => 'admin123'],
            ['username' => 'receptionist', 'email' => 'reception@hawipictures.com', 'phone' => '0914878007', 'role' => User::ROLE_RECEPTIONIST,
                'name' => 'Selamawit (Receptionist)', 'env' => 'ADMIN_RECEPTIONIST_PASSWORD', 'demo' => 'reception123'],
        ];

        foreach ($accounts as $account) {
            if (User::where('username', $account['username'])->exists()) {
                continue; // never overwrite a password that may have been changed
            }

            $password = env($account['env']);
            if (! $password) {
                $password = app()->environment('local', 'testing') ? $account['demo'] : Str::password(16);
                if (! app()->environment('local', 'testing')) {
                    $this->command?->warn("Generated password for {$account['username']}: $password (set {$account['env']} to choose your own)");
                }
            }

            User::create([
                'name' => $account['name'],
                'username' => $account['username'],
                'email' => $account['email'],
                'phone' => $account['phone'],
                'role' => $account['role'],
                'is_active' => true,
                'password' => $password,
            ]);
        }
    }
}
