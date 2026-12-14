<?php

namespace Tests\Feature;

use App\Models\User;
use Tests\TestCase;

class AdminAuthTest extends TestCase
{
    private function getTestPassword(string $role): string
    {
        // Use environment-configured test passwords or generate secure random ones
        return match($role) {
            'owner' => env('TEST_ADMIN_PASSWORD', bin2hex(random_bytes(16))),
            'receptionist' => env('TEST_RECEPTIONIST_PASSWORD', bin2hex(random_bytes(16))),
            default => bin2hex(random_bytes(16)),
        };
    }

    public function test_login_with_username_email_or_phone(): void
    {
        $admin = User::where('username', 'admin')->first();
        $testPassword = $this->getTestPassword('owner');
        $admin->update(['password' => $testPassword]);

        // Test login with username, email, and phone
        foreach (['admin', strtoupper($admin->email), $admin->phone] as $identifier) {
            $this->postJson('/api/admin/login', ['identifier' => $identifier, 'password' => $testPassword])
                ->assertOk()
                ->assertJsonPath('data.user.username', 'admin')
                ->assertJsonPath('data.user.role', 'owner')
                ->assertJsonPath('data.user.roleLabel', 'Studio Owner')
                ->assertJsonStructure(['data' => ['token']]);
        }

        $receptionist = User::where('username', 'receptionist')->first();
        $receptionistPassword = $this->getTestPassword('receptionist');
        $receptionist->update(['password' => $receptionistPassword]);
        
        $this->postJson('/api/admin/login', ['identifier' => 'receptionist', 'password' => $receptionistPassword])
            ->assertOk()->assertJsonPath('data.user.roleLabel', 'Receptionist');
    }

    public function test_bad_credentials_and_inactive_accounts_are_rejected(): void
    {
        $admin = User::where('username', 'admin')->first();
        $testPassword = $this->getTestPassword('owner');
        $admin->update(['password' => $testPassword]);

        $this->assertApiError($this->postJson('/api/admin/login', ['identifier' => 'admin', 'password' => 'wrong-password']), 401, 'INVALID_CREDENTIALS');
        $this->assertApiError($this->postJson('/api/admin/login', ['identifier' => 'nonexistent-user', 'password' => $testPassword]), 401, 'INVALID_CREDENTIALS');

        User::where('username', 'admin')->update(['is_active' => false]);
        $this->assertApiError($this->postJson('/api/admin/login', ['identifier' => 'admin', 'password' => $testPassword]), 401, 'INVALID_CREDENTIALS');
    }

    public function test_token_grants_access_until_logout(): void
    {
        $admin = User::where('username', 'admin')->first();
        $testPassword = $this->getTestPassword('owner');
        $admin->update(['password' => $testPassword]);

        $token = $this->postJson('/api/admin/login', ['identifier' => 'admin', 'password' => $testPassword])->json('data.token');
        $auth = ['Authorization' => "Bearer $token"];

        $this->getJson('/api/admin/me', $auth)->assertOk()->assertJsonPath('data.user.username', 'admin');
        $this->getJson('/api/admin/bookings', $auth)->assertOk();

        $this->postJson('/api/admin/logout', [], $auth)->assertOk();
        $this->app['auth']->forgetGuards();
        $this->assertApiError($this->getJson('/api/admin/me', $auth), 401, 'UNAUTHENTICATED');
    }

    public function test_expired_tokens_are_rejected(): void
    {
        $admin = User::where('username', 'admin')->first();
        $testPassword = $this->getTestPassword('owner');
        $admin->update(['password' => $testPassword]);

        $token = $this->postJson('/api/admin/login', ['identifier' => 'admin', 'password' => $testPassword])->json('data.token');
        $this->travel(13)->hours();

        $this->assertApiError($this->getJson('/api/admin/me', ['Authorization' => "Bearer $token"]), 401, 'UNAUTHENTICATED');
    }

    public function test_admin_endpoints_require_authentication(): void
    {
        foreach ([
            ['get', '/api/admin/bookings'], ['get', '/api/admin/packages'], ['get', '/api/admin/gallery'],
            ['get', '/api/admin/activity-log'], ['get', '/api/admin/reports'],
            ['put', '/api/admin/settings'], ['post', '/api/admin/packages'],
        ] as [$method, $url]) {
            $this->assertApiError($this->json($method, $url), 401, 'UNAUTHENTICATED');
        }
    }

    public function test_pin_login_uses_configured_pins_only(): void
    {
        $randomPin = bin2hex(random_bytes(3)); // Generate random 6-character PIN
        $this->assertApiError($this->postJson('/api/admin/auth', ['passcode' => $randomPin]), 401, 'INVALID_CREDENTIALS');

        $testPin = bin2hex(random_bytes(2)); // 4-character PIN for testing
        config(['hawi.admin_pins.receptionist' => $testPin]);
        $this->postJson('/api/admin/auth', ['role' => 'receptionist', 'passcode' => $testPin])->assertOk()
            ->assertJsonPath('data.role', 'receptionist')
            ->assertJsonPath('data.fullName', 'Selamawit (Receptionist)')
            ->assertJsonStructure(['data' => ['token', 'user']]);
        $this->assertApiError($this->postJson('/api/admin/auth', ['role' => 'owner', 'passcode' => $testPin]), 401, 'INVALID_CREDENTIALS');
        // No staff account exists, so a valid staff PIN still cannot sign in.
        $staffPin = bin2hex(random_bytes(2));
        config(['hawi.admin_pins.staff' => $staffPin]);
        $this->assertApiError($this->postJson('/api/admin/auth', ['passcode' => $staffPin]), 401, 'INVALID_CREDENTIALS');
    }

    public function test_login_is_rate_limited(): void
    {
        $admin = User::where('username', 'admin')->first();
        $admin->update(['password' => bin2hex(random_bytes(16))]);

        for ($i = 0; $i < 5; $i++) {
            $this->postJson('/api/admin/login', ['identifier' => 'admin', 'password' => "wrong-attempt-$i"]);
        }

        $testPassword = $this->getTestPassword('owner');
        $admin->update(['password' => $testPassword]);
        $this->assertApiError($this->postJson('/api/admin/login', ['identifier' => 'admin', 'password' => $testPassword]), 429, 'RATE_LIMIT_EXCEEDED');
    }

    public function test_staff_cannot_list_or_manage_bookings(): void
    {
        $randomPassword = bin2hex(random_bytes(16));
        $randomEmail = 'test-' . bin2hex(random_bytes(4)) . '@example.com';
        $randomUsername = 'test-' . bin2hex(random_bytes(4));
        
        $staff = User::create([
            'name' => 'Test Staff Member',
            'username' => $randomUsername,
            'email' => $randomEmail,
            'role' => 'staff',
            'password' => $randomPassword,
        ]);
        $token = $staff->createToken('t', ['staff'])->plainTextToken;
        $auth = ['Authorization' => "Bearer $token"];

        // Employees see their own work through /api/admin/me/assignments, never the booking list (prices, payments).
        $this->assertApiError($this->getJson('/api/admin/bookings', $auth), 403, 'FORBIDDEN');
        $this->getJson('/api/admin/me/dashboard', $auth)->assertOk();
        $this->assertApiError($this->getJson('/api/admin/packages', $auth), 403, 'FORBIDDEN');
        $this->assertApiError($this->patchJson('/api/admin/bookings/HAWI-2026-8319', ['action' => 'confirm'], $auth), 403, 'FORBIDDEN');
    }
}
