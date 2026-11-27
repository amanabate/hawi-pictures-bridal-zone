<?php

namespace Tests\Feature;

use App\Models\User;
use Tests\TestCase;

class AdminAuthTest extends TestCase
{
    public function test_login_with_username_email_or_phone(): void
    {
        foreach (['admin', 'ADMIN@hawipictures.com', '0988018016'] as $identifier) {
            $this->postJson('/api/admin/login', ['identifier' => $identifier, 'password' => 'admin123'])
                ->assertOk()
                ->assertJsonPath('data.user.username', 'admin')
                ->assertJsonPath('data.user.role', 'owner')
                ->assertJsonPath('data.user.roleLabel', 'Studio Owner')
                ->assertJsonStructure(['data' => ['token']]);
        }

        $this->postJson('/api/admin/login', ['identifier' => 'receptionist', 'password' => 'reception123'])
            ->assertOk()->assertJsonPath('data.user.roleLabel', 'Receptionist');
    }

    public function test_bad_credentials_and_inactive_accounts_are_rejected(): void
    {
        $this->assertApiError($this->postJson('/api/admin/login', ['identifier' => 'admin', 'password' => 'wrong']), 401, 'INVALID_CREDENTIALS');
        $this->assertApiError($this->postJson('/api/admin/login', ['identifier' => 'ghost', 'password' => 'admin123']), 401, 'INVALID_CREDENTIALS');

        User::where('username', 'admin')->update(['is_active' => false]);
        $this->assertApiError($this->postJson('/api/admin/login', ['identifier' => 'admin', 'password' => 'admin123']), 401, 'INVALID_CREDENTIALS');
    }

    public function test_token_grants_access_until_logout(): void
    {
        $token = $this->postJson('/api/admin/login', ['identifier' => 'admin', 'password' => 'admin123'])->json('data.token');
        $auth = ['Authorization' => "Bearer $token"];

        $this->getJson('/api/admin/me', $auth)->assertOk()->assertJsonPath('data.user.username', 'admin');
        $this->getJson('/api/admin/bookings', $auth)->assertOk();

        $this->postJson('/api/admin/logout', [], $auth)->assertOk();
        $this->app['auth']->forgetGuards();
        $this->assertApiError($this->getJson('/api/admin/me', $auth), 401, 'UNAUTHENTICATED');
    }

    public function test_expired_tokens_are_rejected(): void
    {
        $token = $this->postJson('/api/admin/login', ['identifier' => 'admin', 'password' => 'admin123'])->json('data.token');
        $this->travel(13)->hours();

        $this->assertApiError($this->getJson('/api/admin/me', ['Authorization' => "Bearer $token"]), 401, 'UNAUTHENTICATED');
    }

    public function test_admin_endpoints_require_authentication(): void
    {
        foreach ([
            ['get', '/api/admin/bookings'], ['get', '/api/admin/packages'], ['get', '/api/admin/gallery'],
            ['get', '/api/admin/capacity'], ['get', '/api/admin/activity-log'], ['get', '/api/admin/reports'],
            ['put', '/api/admin/settings'], ['post', '/api/admin/packages'],
        ] as [$method, $url]) {
            $this->assertApiError($this->json($method, $url), 401, 'UNAUTHENTICATED');
        }
    }

    public function test_pin_login_uses_configured_pins_only(): void
    {
        $this->assertApiError($this->postJson('/api/admin/auth', ['passcode' => 'hawi2026']), 401, 'INVALID_CREDENTIALS');

        config(['hawi.admin_pins.receptionist' => '4321']);
        $this->postJson('/api/admin/auth', ['role' => 'receptionist', 'passcode' => '4321'])->assertOk()
            ->assertJsonPath('data.role', 'receptionist')
            ->assertJsonPath('data.fullName', 'Selamawit (Receptionist)')
            ->assertJsonStructure(['data' => ['token', 'user']]);
        $this->assertApiError($this->postJson('/api/admin/auth', ['role' => 'owner', 'passcode' => '4321']), 401, 'INVALID_CREDENTIALS');
        // No staff account exists, so a valid staff PIN still cannot sign in.
        config(['hawi.admin_pins.staff' => '1111']);
        $this->assertApiError($this->postJson('/api/admin/auth', ['passcode' => '1111']), 401, 'INVALID_CREDENTIALS');
    }

    public function test_login_is_rate_limited(): void
    {
        for ($i = 0; $i < 5; $i++) {
            $this->postJson('/api/admin/login', ['identifier' => 'admin', 'password' => "guess$i"]);
        }
        $this->assertApiError($this->postJson('/api/admin/login', ['identifier' => 'admin', 'password' => 'admin123']), 429, 'RATE_LIMIT_EXCEEDED');
    }

    public function test_staff_only_see_assigned_bookings_and_cannot_manage(): void
    {
        $staff = User::create([
            'name' => 'Abebe Kebede', 'username' => 'abebe', 'email' => 'abebe@hawipictures.com',
            'role' => 'staff', 'password' => 'secret-pass-1',
        ]);
        $token = $staff->createToken('t', ['staff'])->plainTextToken;
        $auth = ['Authorization' => "Bearer $token"];

        $codes = collect($this->getJson('/api/admin/bookings', $auth)->assertOk()->json('data'))->pluck('booking_code')->sort()->values()->all();
        $this->assertSame(['HAWI-2026-7840', 'HAWI-2026-9142'], $codes); // demo bookings listing "Abebe Kebede"

        $this->assertApiError($this->getJson('/api/admin/packages', $auth), 403, 'FORBIDDEN');
        $this->assertApiError($this->patchJson('/api/admin/bookings/HAWI-2026-8319', ['action' => 'confirm'], $auth), 403, 'FORBIDDEN');
    }
}
