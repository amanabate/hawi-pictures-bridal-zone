<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use Tests\TestCase;

class StudioContactTest extends TestCase
{
    private function payload(array $overrides = []): array
    {
        return array_merge([
            'phones' => [
                ['label' => 'Bookings', 'number' => '+251 911 22 33 44'],
                ['label' => 'Salon', 'number' => '0114 55 66 77'],
            ],
            'accounts' => [
                ['provider' => 'telebirr', 'accountName' => 'Hawi Habtamu', 'accountNumber' => '0911223344'],
                ['provider' => 'dashen', 'accountName' => 'Hawi Pictures', 'accountNumber' => '5001 2345 6789'],
            ],
        ], $overrides);
    }

    public function test_owner_updates_phones_and_accounts_and_public_site_sees_them(): void
    {
        $this->actAsOwner();
        $this->putJson('/api/admin/studio-contact', $this->payload())->assertOk()
            ->assertJsonPath('data.contact_phones.0.number', '0911223344')
            ->assertJsonPath('data.contact_phones.1.number', '0114556677');

        $this->app['auth']->forgetGuards();
        $this->getJson('/api/public/settings/public')->assertOk()
            ->assertJsonPath('data.contact_phones', [
                ['label' => 'Bookings', 'number' => '0911223344'],
                ['label' => 'Salon', 'number' => '0114556677'],
            ])
            ->assertJsonPath('data.deposit_accounts.1', [
                'provider' => 'dashen', 'accountName' => 'Hawi Pictures', 'accountNumber' => '5001 2345 6789',
            ])
            ->assertJsonCount(2, 'data.deposit_accounts');

        $this->assertTrue(ActivityLog::where('title', 'Phone Numbers & Deposit Accounts Updated')->exists());
    }

    public function test_only_the_owner_can_edit(): void
    {
        $this->putJson('/api/admin/studio-contact', $this->payload())->assertStatus(401);

        $this->actAsReceptionist();
        $this->assertApiError($this->putJson('/api/admin/studio-contact', $this->payload()), 403, 'FORBIDDEN');
    }

    public function test_validation(): void
    {
        $this->actAsOwner();

        $this->putJson('/api/admin/studio-contact', $this->payload(['phones' => [['label' => 'One', 'number' => '0911223344']]]))
            ->assertStatus(400);
        $this->assertApiError(
            $this->putJson('/api/admin/studio-contact', $this->payload(['phones' => [
                ['label' => 'A', 'number' => '12345'], ['label' => 'B', 'number' => '0911223344'],
            ]])),
            400, 'INVALID_PHONE'
        );
        $this->putJson('/api/admin/studio-contact', $this->payload(['accounts' => [
            ['provider' => 'cbe', 'accountName' => 'A', 'accountNumber' => '1'],
            ['provider' => 'cbe', 'accountName' => 'B', 'accountNumber' => '2'],
        ]]))->assertStatus(400);
        $this->putJson('/api/admin/studio-contact', $this->payload(['accounts' => [
            ['provider' => 'paypal', 'accountName' => 'A', 'accountNumber' => '1'],
        ]]))->assertStatus(400);
        $this->putJson('/api/admin/studio-contact', $this->payload(['accounts' => [
            ['provider' => 'cbe', 'accountName' => 'A', 'accountNumber' => 'abc'],
        ]]))->assertStatus(400);
        $this->putJson('/api/admin/studio-contact', $this->payload(['accounts' => []]))->assertStatus(400);
    }
}
