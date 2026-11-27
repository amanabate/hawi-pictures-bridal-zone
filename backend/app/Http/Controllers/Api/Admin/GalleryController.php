<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\GalleryItem;
use App\Services\ActivityLogger;
use App\Services\MediaStorage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class GalleryController extends Controller
{
    public function __construct(
        private readonly ActivityLogger $logger,
        private readonly MediaStorage $media,
    ) {}

    /** Every item including the trash, in display order. */
    public function index(): JsonResponse
    {
        return response()->json(['success' => true, 'data' => GalleryItem::withTrashed()->orderBy('sort_order')->get()]);
    }

    /** One item, or {items: [...]} for a multi-upload. New items go to the top. */
    public function store(Request $request): JsonResponse
    {
        $multiple = $request->has('items');
        $rows = $multiple
            ? $request->validate(['items' => ['required', 'array', 'max:50']])['items']
            : [$request->all()];

        $payloads = collect($rows)->map(fn ($row) => $this->validateItem((array) $row, creating: true));

        $created = DB::transaction(function () use ($payloads, $multiple) {
            $top = (GalleryItem::withTrashed()->min('sort_order') ?? 0) - $payloads->count();
            $created = $payloads->values()->map(fn (array $data, int $i) => GalleryItem::create($data + [
                'id' => $data['id'] ?? 'gal-'.Str::lower(Str::random(10)),
                'sort_order' => $top + $i,
            ]));

            $first = $created->first();
            $this->logger->log(
                'GALLERY_ADDED',
                $multiple ? 'Multiple Gallery Items Uploaded' : 'Gallery Item Added',
                'gallery', 'gallery_items', $multiple ? '*' : $first->id,
                $multiple
                    ? "Uploaded {$created->count()} media items"
                    : sprintf('Added %s "%s" (%s)', $first->type === 'video_link' ? 'video' : 'image', $first->title, $first->category),
                null, $multiple ? ['ids' => $created->pluck('id')] : $first->toArray()
            );

            return $created;
        });

        return response()->json(['success' => true, 'data' => $multiple ? $created : $created->first()]);
    }

    public function update(Request $request, GalleryItem $galleryItem): JsonResponse
    {
        $data = $this->validateItem($request->all(), creating: false);
        $before = $galleryItem->toArray();
        $oldUrl = $galleryItem->url;

        DB::transaction(function () use ($galleryItem, $data, $before) {
            $galleryItem->fill($data)->save();
            $visibilityOnly = array_keys($data) === ['is_visible'];
            $this->logger->log(
                'GALLERY_UPDATED',
                $visibilityOnly ? ($galleryItem->is_visible ? 'Gallery Item Activated' : 'Gallery Item Hidden') : 'Gallery Item Updated',
                'gallery', 'gallery_items', $galleryItem->id,
                $visibilityOnly
                    ? "Toggled visibility of item {$galleryItem->id} to ".($galleryItem->is_visible ? 'active' : 'hidden')
                    : "Updated \"{$galleryItem->title}\"",
                $before, $galleryItem->toArray()
            );
        });

        if ($oldUrl !== $galleryItem->url) {
            $this->media->deleteStoredImage($oldUrl);
        }

        return response()->json(['success' => true, 'data' => $galleryItem->fresh()]);
    }

    /**
     * {action, ids?, targetCategory?, orderedIds?}. Actions: reorder, bulk_hide,
     * bulk_show, bulk_delete (to trash), bulk_restore, bulk_move, bulk_purge, empty_trash.
     */
    public function bulk(Request $request): JsonResponse
    {
        $action = (string) $request->input('action');

        if ($action === 'reorder') {
            $ids = $request->validate(['orderedIds' => ['required', 'array'], 'orderedIds.*' => ['string']])['orderedIds'];
            DB::transaction(function () use ($ids) {
                foreach (array_values($ids) as $index => $id) {
                    GalleryItem::withTrashed()->whereKey($id)->update(['sort_order' => $index]);
                }
                $this->logger->log('GALLERY_REORDERED', 'Gallery Reordered', 'gallery', 'gallery_items', '*', 'Reordered gallery portfolio sequence');
            });

            return $this->done('Reordered successfully', count($ids));
        }

        if ($action === 'empty_trash') {
            return $this->purge(GalleryItem::onlyTrashed()->get(), 'Gallery Trash Emptied', 'Emptied %d trashed gallery items permanently');
        }

        $ids = $request->validate(['ids' => ['required', 'array', 'min:1'], 'ids.*' => ['string']], [
            'ids.required' => 'No items selected.',
        ])['ids'];
        $items = GalleryItem::withTrashed()->whereKey($ids);
        $count = count($ids);

        if ($action === 'bulk_purge') {
            return $this->purge($items->get(), 'Gallery Permanently Deleted', 'Permanently deleted %d item(s)');
        }

        $category = strtolower((string) $request->input('targetCategory'));
        if ($action === 'bulk_move' && ! in_array($category, GalleryItem::CATEGORIES, true)) {
            throw new ApiException('INVALID_CATEGORY', 'Unknown gallery category.', 400, 'validation.invalid_input');
        }

        [$changes, $title, $details] = match ($action) {
            'bulk_hide' => [['is_visible' => false], 'Gallery Bulk Status Changed', "Set $count item(s) to \"hidden\""],
            'bulk_show' => [['is_visible' => true], 'Gallery Bulk Status Changed', "Set $count item(s) to \"active\""],
            'bulk_delete' => [['deleted_at' => now()], 'Gallery Items Moved to Trash', "Moved $count item(s) to trash"],
            'bulk_restore' => [['deleted_at' => null], 'Gallery Items Restored', "Restored $count item(s) from trash"],
            'bulk_move' => [['category' => $category], 'Gallery Category Moved', "Moved $count item(s) to category \"".ucfirst($category).'"'],
            default => throw new ApiException('INVALID_ACTION', 'Unknown gallery action.', 400, 'errors.invalid_action'),
        };

        DB::transaction(function () use ($items, $changes, $action, $title, $details, $ids) {
            $items->update($changes);
            $this->logger->log(strtoupper("GALLERY_$action"), $title, 'gallery', 'gallery_items', '*', $details, null, ['ids' => $ids]);
        });

        return $this->done('Bulk action applied successfully.', $count);
    }

    /** @param Collection<int, GalleryItem> $items */
    private function purge(Collection $items, string $title, string $detailsFormat): JsonResponse
    {
        DB::transaction(function () use ($items, $title, $detailsFormat) {
            foreach ($items as $item) {
                $item->forceDelete();
            }
            $this->logger->log('GALLERY_PURGED', $title, 'gallery', 'gallery_items', '*', sprintf($detailsFormat, $items->count()), null, ['ids' => $items->pluck('id')]);
        });
        $items->each(fn ($item) => $this->media->deleteStoredImage($item->url));

        return $this->done('Items permanently deleted.', $items->count());
    }

    private function done(string $message, int $count): JsonResponse
    {
        return response()->json(['success' => true, 'data' => ['message' => $message, 'count' => $count]]);
    }

    private function validateItem(array $input, bool $creating): array
    {
        $req = $creating ? 'required' : 'sometimes';
        $data = validator($input, [
            'id' => [$creating ? 'nullable' : 'prohibited', 'string', 'max:64', 'regex:/^[a-z0-9][a-z0-9_-]*$/i', 'unique:gallery_items,id'],
            'category' => [$req, 'string'],
            'type' => ['sometimes', 'in:image,video_link,video'],
            'url' => [$req, 'string', 'max:15000000'],
            'video_embed_url' => ['sometimes', 'nullable', 'string', 'max:2048'],
            'title' => ['sometimes', 'nullable', 'string', 'max:255'],
            'caption' => ['sometimes', 'array'],
            'caption.*' => ['nullable', 'string', 'max:1000'],
            'description' => ['sometimes', 'nullable', 'string', 'max:5000'],
            'description_i18n' => ['sometimes', 'nullable', 'array'],
            'description_i18n.*' => ['nullable', 'string', 'max:5000'],
            'alt_text' => ['sometimes', 'nullable', 'string', 'max:255'],
            'album_name' => ['sometimes', 'nullable', 'string', 'max:255'],
            'is_featured' => ['sometimes', 'boolean'],
            'is_visible' => ['sometimes', 'boolean'],
        ], ['url.required' => 'URL and category are required.', 'category.required' => 'URL and category are required.'])->validate();

        if (isset($data['category'])) {
            $data['category'] = strtolower($data['category']);
            if (! in_array($data['category'], GalleryItem::CATEGORIES, true)) {
                throw new ApiException('INVALID_CATEGORY', 'Unknown gallery category.', 400, 'validation.invalid_input');
            }
        }
        if (isset($data['type']) && $data['type'] === 'video') {
            $data['type'] = 'video_link';
        }
        if (isset($data['url'])) {
            $data['url'] = $this->media->resolveImageUrl($data['url']);
        }
        foreach (['title', 'alt_text'] as $field) {
            if (array_key_exists($field, $data)) {
                $data[$field] ??= '';
            }
        }

        if ($creating) {
            $data += [
                'type' => 'image',
                'title' => 'Wedding Moment',
                'caption' => ['en' => $data['title'] ?? 'Wedding Moment', 'om' => 'Yeroo Cidhaa', 'am' => 'የሰርግ ወቅት'],
                'alt_text' => 'Hawi Pictures Wedding Photography',
                'is_featured' => false,
                'is_visible' => true,
            ];
        }

        return $data;
    }
}
