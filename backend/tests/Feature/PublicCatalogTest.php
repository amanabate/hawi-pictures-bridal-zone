<?php

namespace Tests\Feature;

use App\Models\Package;
use Tests\TestCase;

class PublicCatalogTest extends TestCase
{
    public function test_server_date_reports_addis_ababa_time(): void
    {
        $this->getJson('/api/server-date')
            ->assertOk()
            ->assertJsonPath('data.today', '2026-11-20')
            ->assertJsonPath('data.time', '09:00:00')
            ->assertJsonPath('data.timezone', 'Africa/Addis_Ababa');
    }

    public function test_packages_lists_active_packages_in_order_with_original_fields(): void
    {
        Package::find('paakeejii-8ffaa')->update(['status' => 'hidden']);
        Package::find('paakeejii-7ffaa')->delete();

        $res = $this->getJson('/api/public/packages')->assertOk();

        $this->assertSame(
            ['special-package', 'paakeejii-1ffaa', 'paakeejii-2ffaa', 'paakeejii-3ffaa', 'paakeejii-4ffaa', 'paakeejii-5ffaa', 'paakeejii-6ffaa'],
            collect($res->json('data'))->pluck('id')->all()
        );
        $res->assertJsonPath('data.0.code', 'PKG-SPECIAL')
            ->assertJsonPath('data.0.name.am', 'ልዩ ፓኬጅ (Special Package)')
            ->assertJsonPath('data.0.price_birr', 60000)
            ->assertJsonPath('data.0.old_price', 65000)
            ->assertJsonPath('data.0.price_display', '60,000 Birr')
            ->assertJsonPath('data.0.features.0', '40x60 Album fuula 20')
            ->assertJsonPath('data.0.included_items.0.en', '40x60 Album 20 pages');
    }

    public function test_services_and_reviews(): void
    {
        $this->getJson('/api/public/services')->assertOk()->assertJsonCount(5, 'data')->assertJsonPath('data.0.id', 'srv-photography');

        $reviews = $this->getJson('/api/public/reviews')->assertOk()->assertJsonCount(2, 'data');
        $this->assertSame('Bilen & Henok', $reviews->json('data.0.customer_name'));
    }

    public function test_gallery_filters_by_category_and_hides_hidden_items(): void
    {
        $this->getJson('/api/public/gallery')->assertOk()->assertJsonCount(10, 'data');
        $this->getJson('/api/public/gallery?category=Bridal')->assertOk()->assertJsonCount(2, 'data');
        $this->getJson('/api/public/gallery?category=all')->assertOk()->assertJsonCount(10, 'data');
    }

    public function test_public_settings_expose_only_public_keys(): void
    {
        $res = $this->getJson('/api/public/settings/public')->assertOk()
            ->assertJsonPath('data.contact_phones.0.number', '0988018016')
            ->assertJsonPath('data.deposit_accounts.0.provider', 'cbe');

        $this->assertEqualsCanonicalizing(
            ['contact_phones', 'social_links', 'address', 'opening_hours', 'deposit_accounts', 'cancellation_policy', 'notice_text'],
            array_keys($res->json('data'))
        );
    }

    public function test_booking_policies_are_publicly_readable(): void
    {
        $this->getJson('/api/admin/settings')->assertOk()
            ->assertJsonPath('data.booking_min_days_ahead', 0)
            ->assertJsonPath('data.period_end_times.morning', '12:00');
    }
}
