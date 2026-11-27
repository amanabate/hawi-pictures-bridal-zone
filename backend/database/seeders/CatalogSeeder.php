<?php

namespace Database\Seeders;

use App\Models\GalleryItem;
use App\Models\Package;
use App\Models\Service;
use Illuminate\Database\Seeder;

/**
 * Packages merge the admin/UI record (tagline, display price, features...) with
 * the API record (code, multilingual description, included items, old price).
 * Gallery items are the 10 photos the admin gallery started with.
 */
class CatalogSeeder extends Seeder
{
    use SeedData;

    public function run(): void
    {
        $api = collect($this->seedData('packages_backend'))->keyBy('id');

        foreach ($this->seedData('packages_frontend') as $index => $ui) {
            $row = $api->get($ui['id'], []);
            Package::withTrashed()->updateOrCreate(['id' => $ui['id']], [
                'code' => $row['code'] ?? 'PKG-'.strtoupper(substr(md5($ui['id']), 0, 6)),
                'display_name' => $ui['name'],
                'name' => [
                    'en' => $ui['nameEnglish'] ?? $ui['name'],
                    'om' => $ui['nameAfaanOromoo'] ?? $ui['name'],
                    'am' => $ui['nameAmharic'] ?? $ui['name'],
                ],
                'description' => $row['description'] ?? ['en' => '', 'om' => $ui['tagline'], 'am' => ''],
                'tagline' => $ui['tagline'],
                'price_birr' => $ui['price'],
                'price_display' => $ui['priceDisplay'],
                'deposit_display' => $ui['depositAmount'],
                'deposit_type' => $row['deposit_type'] ?? 'fixed',
                'deposit_value' => $row['deposit_value'] ?? null,
                'included_items' => $row['included_items'] ?? [],
                'features' => $ui['features'],
                'deliverables' => $ui['deliverables'],
                'badge' => $ui['badge'] ?? 'none',
                'status' => 'active',
                'category' => $ui['category'],
                'category_label' => $ui['categoryLabel'],
                'days_coverage' => $ui['daysCoverage'],
                'team' => $ui['team'],
                'image' => $ui['image'],
                'ideal_for' => $ui['idealFor'],
                'sort_order' => $index,
                'old_price' => $row['old_price'] ?? null,
                'deleted_at' => null,
            ]);
        }

        foreach ($this->seedData('services') as $service) {
            Service::updateOrCreate(['id' => $service['id']], $service);
        }

        $photos = $this->seedData('gallery_photos');
        $count = count($photos);
        foreach ($photos as $index => $photo) {
            $i18n = $photo['captionI18n'] ?? ['en' => $photo['caption'], 'om' => $photo['caption'], 'am' => $photo['caption']];
            GalleryItem::withTrashed()->updateOrCreate(['id' => $photo['id']], [
                'category' => strtolower($photo['category']),
                'type' => 'image',
                'url' => $photo['imageUrl'],
                'title' => mb_substr($photo['caption'], 0, 48),
                'caption' => $i18n,
                'description' => $photo['caption'],
                'description_i18n' => $i18n,
                'alt_text' => $photo['altText'] ?? '',
                'album_name' => $photo['location'] ?? null,
                'is_featured' => $index < 4,
                'is_visible' => true,
                'sort_order' => $index,
                'created_at' => now()->subDays($count - $index),
            ]);
        }
    }
}
