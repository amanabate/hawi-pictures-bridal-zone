<?php

namespace App\Http\Controllers\Api\PublicApi;

use App\Http\Controllers\Controller;
use App\Models\GalleryItem;
use App\Models\Package;
use App\Models\Service;
use App\Models\SiteSetting;
use App\Support\StudioContact;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CatalogController extends Controller
{
    /** Active, non-deleted packages in display order. */
    public function packages(): JsonResponse
    {
        return $this->ok(Package::where('status', 'active')->orderBy('sort_order')->get());
    }

    public function services(): JsonResponse
    {
        return $this->ok(Service::where('is_visible', true)->orderBy('sort_order')->get());
    }

    /** Visible gallery items, optionally ?category=wedding|bridal|makeup|traditional|studio. */
    public function gallery(Request $request): JsonResponse
    {
        $category = strtolower((string) $request->query('category', ''));

        return $this->ok(GalleryItem::where('is_visible', true)
            ->when($category !== '' && $category !== 'all', fn ($q) => $q->where('category', $category))
            ->orderBy('sort_order')
            ->get());
    }

    /** Contact and payment details safe to show publicly. */
    public function settings(): JsonResponse
    {
        $keys = ['social_links', 'address', 'opening_hours', 'cancellation_policy', 'notice_text'];
        $values = SiteSetting::whereIn('key', $keys)->pluck('value', 'key');

        return $this->ok(collect($keys)->mapWithKeys(fn ($k) => [$k => $values[$k] ?? null])->merge([
            'contact_phones' => StudioContact::phones(),
            'deposit_accounts' => StudioContact::accounts(),
        ]));
    }

    private function ok(mixed $data): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $data]);
    }
}
