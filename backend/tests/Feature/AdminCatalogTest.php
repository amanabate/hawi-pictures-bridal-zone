<?php

namespace Tests\Feature;

use App\Models\GalleryItem;
use App\Models\Package;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class AdminCatalogTest extends TestCase
{
    private function pngDataUrl(): string
    {
        $img = imagecreatetruecolor(4, 4);
        ob_start();
        imagepng($img);

        return 'data:image/png;base64,'.base64_encode(ob_get_clean());
    }

    // ------------------------------------------------------------- packages

    public function test_index_and_trash_listing(): void
    {
        $this->actAsReceptionist();
        Package::find('paakeejii-8ffaa')->delete();

        $this->getJson('/api/admin/packages')->assertOk()->assertJsonCount(8, 'data');
        $this->getJson('/api/admin/packages?includeDeleted=true')->assertOk()->assertJsonCount(9, 'data');
    }

    public function test_owner_creates_package_and_receptionist_cannot(): void
    {
        $payload = [
            'id' => 'royal-gold', 'display_name' => 'Royal Gold', 'price_birr' => 90000, 'price_display' => '90,000 Birr',
            'tagline' => 'Everything', 'features' => ['Drone'], 'deliverables' => ['Album'], 'badge' => 'popular',
            'category' => 'special', 'image' => '/images/hawi_hero_wedding_1793302555646.jpg',
        ];

        $this->actAsReceptionist();
        $this->assertApiError($this->postJson('/api/admin/packages', $payload), 403, 'FORBIDDEN');

        $this->actAsOwner();
        $this->postJson('/api/admin/packages', $payload)->assertOk()
            ->assertJsonPath('data.id', 'royal-gold')
            ->assertJsonPath('data.name.en', 'Royal Gold')
            ->assertJsonPath('data.sort_order', 9);
        $this->assertApiError($this->postJson('/api/admin/packages', $payload), 400, 'VALIDATION_ERROR'); // duplicate id
        $this->assertApiError($this->postJson('/api/admin/packages', ['display_name' => 'X']), 400, 'VALIDATION_ERROR');
    }

    public function test_only_the_owner_edits_packages(): void
    {
        $this->actAsReceptionist();
        $pkg = Package::find('paakeejii-3ffaa');

        // Receptionists read packages (booking form) but change neither content nor prices.
        $this->assertApiError($this->patchJson('/api/admin/packages/paakeejii-3ffaa', ['tagline' => 'New tagline']), 403, 'FORBIDDEN');
        $this->assertApiError($this->patchJson('/api/admin/packages/paakeejii-3ffaa', ['price_birr' => 1000]), 403, 'FORBIDDEN');
        $this->assertApiError($this->patchJson('/api/admin/packages', ['action' => 'reorder', 'orderedIds' => ['special-package']]), 403, 'FORBIDDEN');

        $this->actAsOwner();
        $this->patchJson('/api/admin/packages/paakeejii-3ffaa', [
            'tagline' => 'New tagline', 'price_birr' => 32000, 'price_display' => $pkg->price_display, 'status' => 'active',
        ])->assertOk()->assertJsonPath('data.tagline', 'New tagline');
        $this->patchJson('/api/admin/packages/paakeejii-3ffaa', ['price_birr' => 33000, 'price_display' => '33,000 Birr'])->assertOk()
            ->assertJsonPath('data.price_birr', 33000);
    }

    public function test_status_toggle_duplicate_and_reorder(): void
    {
        $this->actAsOwner();

        $this->patchJson('/api/admin/packages/paakeejii-1ffaa', ['status' => 'hidden'])->assertOk()->assertJsonPath('data.status', 'hidden');
        $this->getJson('/api/public/packages')->assertJsonCount(8, 'data');

        $copy = $this->patchJson('/api/admin/packages/special-package', ['action' => 'duplicate', 'newId' => 'special-package-copy'])->assertOk()
            ->assertJsonPath('data.display_name', 'Special Package (Copy)')
            ->assertJsonPath('data.price_birr', 60000);
        $this->assertNotSame('PKG-SPECIAL', $copy->json('data.code'));

        $this->patchJson('/api/admin/packages', ['action' => 'reorder', 'orderedIds' => ['paakeejii-8ffaa', 'special-package']])->assertOk();
        $this->assertSame(0, Package::find('paakeejii-8ffaa')->sort_order);
        $this->assertSame(1, Package::find('special-package')->sort_order);
    }

    public function test_trash_restore_and_permanent_delete_rules(): void
    {
        $this->actAsReceptionist();
        $this->assertApiError($this->deleteJson('/api/admin/packages/paakeejii-8ffaa'), 403, 'FORBIDDEN');

        $this->actAsOwner();
        // Package with bookings: may be trashed (with a warning) but never purged.
        $this->deleteJson('/api/admin/packages/special-package')->assertOk()
            ->assertJsonPath('data.has_bookings', true)->assertJsonPath('data.booking_count', 1);
        $this->assertApiError($this->deleteJson('/api/admin/packages/special-package?permanent=true'), 409, 'PACKAGE_HAS_BOOKINGS');
        $this->patchJson('/api/admin/packages/special-package', ['action' => 'restore'])->assertOk()->assertJsonPath('data.deleted_at', null);

        $this->deleteJson('/api/admin/packages/paakeejii-8ffaa')->assertOk()->assertJsonPath('data.has_bookings', false);
        $this->deleteJson('/api/admin/packages/paakeejii-6ffaa')->assertOk(); // has a booking
        $this->patchJson('/api/admin/packages', ['action' => 'empty_trash'])->assertOk()
            ->assertJsonPath('data.deleted', 1)
            ->assertJsonPath('data.kept_with_bookings', ['paakeejii-6ffaa']);
        $this->assertNull(Package::withTrashed()->find('paakeejii-8ffaa'));
    }

    public function test_package_image_upload_is_stored(): void
    {
        Storage::fake('public');
        $this->actAsOwner();

        $url = $this->patchJson('/api/admin/packages/paakeejii-7ffaa', ['image' => $this->pngDataUrl()])->assertOk()->json('data.image');
        $this->assertMatchesRegularExpression('#^/storage/packages/[0-9a-f-]{36}\.png$#', $url);
        Storage::disk('public')->assertExists(substr($url, strlen('/storage/')));
    }

    // -------------------------------------------------------------- gallery

    public function test_gallery_upload_from_data_url_and_url(): void
    {
        Storage::fake('public');
        $this->actAsReceptionist();
        $this->assertApiError($this->postJson('/api/admin/gallery', ['category' => 'Bridal', 'url' => '/x.jpg']), 403, 'FORBIDDEN');
        $this->actAsOwner();

        $item = $this->postJson('/api/admin/gallery', [
            'category' => 'Bridal', 'type' => 'image', 'url' => $this->pngDataUrl(),
            'title' => 'Veil', 'caption' => ['en' => 'Veil', 'om' => 'Veelloo', 'am' => 'ቬሎ'],
        ])->assertOk()->assertJsonPath('data.category', 'bridal')->json('data');

        Storage::disk('public')->assertExists(substr($item['url'], strlen('/storage/')));
        $this->assertLessThan(GalleryItem::where('id', 'photo-1')->value('sort_order'), $item['sort_order']); // new items first

        $this->postJson('/api/admin/gallery', ['items' => [
            ['category' => 'Studio', 'url' => 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'type' => 'video', 'title' => 'Film'],
            ['category' => 'Makeup', 'url' => '/images/hawi_bridal_makeup_1793302556782.jpg', 'title' => 'Glam'],
        ]])->assertOk()->assertJsonCount(2, 'data')->assertJsonPath('data.0.type', 'video_link');

        $this->assertApiError($this->postJson('/api/admin/gallery', ['category' => 'Bridal', 'url' => 'data:image/png;base64,'.base64_encode('not an image at all')]), 400, 'INVALID_FILE_TYPE');
        $this->assertApiError($this->postJson('/api/admin/gallery', ['category' => 'Bridal', 'url' => 'javascript:alert(1)']), 400, 'INVALID_URL');
        $this->assertApiError($this->postJson('/api/admin/gallery', ['category' => 'Food', 'url' => '/x.jpg']), 400, 'INVALID_CATEGORY');
        $this->assertApiError($this->postJson('/api/admin/gallery', ['url' => '/x.jpg']), 400, 'VALIDATION_ERROR');
    }

    public function test_gallery_update_and_bulk_actions(): void
    {
        $this->actAsReceptionist();
        $this->assertApiError($this->getJson('/api/admin/gallery'), 403, 'FORBIDDEN');
        $this->actAsOwner();

        $this->patchJson('/api/admin/gallery/photo-1', ['title' => 'Garden vows', 'is_featured' => false])->assertOk()
            ->assertJsonPath('data.title', 'Garden vows')->assertJsonPath('data.is_featured', false);

        $this->patchJson('/api/admin/gallery', ['action' => 'bulk_hide', 'ids' => ['photo-2', 'photo-3']])->assertOk();
        $this->getJson('/api/public/gallery')->assertJsonCount(8, 'data');
        $this->patchJson('/api/admin/gallery', ['action' => 'bulk_show', 'ids' => ['photo-2']])->assertOk();

        $this->patchJson('/api/admin/gallery', ['action' => 'bulk_move', 'ids' => ['photo-4'], 'targetCategory' => 'Studio'])->assertOk();
        $this->assertSame('studio', GalleryItem::find('photo-4')->category);

        $this->patchJson('/api/admin/gallery', ['action' => 'bulk_delete', 'ids' => ['photo-5', 'photo-6']])->assertOk();
        $this->getJson('/api/public/gallery')->assertJsonCount(7, 'data'); // photo-3 hidden, 5 and 6 trashed
        $this->getJson('/api/admin/gallery')->assertJsonCount(10, 'data'); // admin still sees the trash
        $this->patchJson('/api/admin/gallery', ['action' => 'bulk_restore', 'ids' => ['photo-5']])->assertOk();

        $this->patchJson('/api/admin/gallery', ['action' => 'empty_trash'])->assertOk()->assertJsonPath('data.count', 1);
        $this->patchJson('/api/admin/gallery', ['action' => 'bulk_purge', 'ids' => ['photo-10']])->assertOk();
        $this->assertSame(8, GalleryItem::withTrashed()->count());

        $this->patchJson('/api/admin/gallery', ['action' => 'reorder', 'orderedIds' => ['photo-9', 'photo-1']])->assertOk();
        $this->assertSame(0, GalleryItem::find('photo-9')->sort_order);

        $this->assertApiError($this->patchJson('/api/admin/gallery', ['action' => 'bulk_hide']), 400, 'VALIDATION_ERROR');
        $this->assertApiError($this->patchJson('/api/admin/gallery', ['action' => 'explode', 'ids' => ['photo-1']]), 400, 'INVALID_ACTION');
    }
}
