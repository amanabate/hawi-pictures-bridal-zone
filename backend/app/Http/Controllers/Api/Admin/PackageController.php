<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Package;
use App\Models\User;
use App\Services\ActivityLogger;
use App\Services\MediaStorage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class PackageController extends Controller
{
    /** Pricing fields only the Studio Owner may change. */
    private const PRICE_FIELDS = ['price_birr', 'price_display', 'deposit_type', 'deposit_value', 'deposit_display', 'old_price'];

    public function __construct(
        private readonly ActivityLogger $logger,
        private readonly MediaStorage $media,
    ) {}

    /** All packages in display order; ?includeDeleted=true adds the trash. */
    public function index(Request $request): JsonResponse
    {
        $packages = Package::query()
            ->when($request->query('includeDeleted') === 'true', fn ($q) => $q->withTrashed())
            ->orderBy('sort_order')
            ->get();

        return response()->json(['success' => true, 'data' => $packages]);
    }

    /** Create a package (owner). The client may supply the slug id. */
    public function store(Request $request): JsonResponse
    {
        $data = $this->validated($request, creating: true);

        $package = DB::transaction(function () use ($data) {
            $package = Package::create($data + [
                'id' => $data['id'] ?? 'pkg-'.Str::lower(Str::random(8)),
                'code' => $this->uniqueCode(),
                'sort_order' => (Package::withTrashed()->max('sort_order') ?? 0) + 1,
            ]);

            $this->logger->log(
                'PACKAGE_CREATED', 'Package Created', 'packages', 'packages', $package->id,
                "Created new package \"{$package->display_name}\" ({$package->price_display})",
                null, $package->toArray()
            );

            return $package;
        });

        return response()->json(['success' => true, 'data' => $package->fresh()]);
    }

    /** Update fields, or {action: duplicate|restore}. */
    public function update(Request $request, Package $package): JsonResponse
    {
        return match ($request->input('action')) {
            'duplicate' => $this->duplicate($request, $package),
            'restore' => $this->restore($package),
            null => $this->updateFields($request, $package),
            default => throw new ApiException('INVALID_ACTION', 'Unknown package action.', 400, 'errors.invalid_action'),
        };
    }

    /** {action: reorder, orderedIds} or {action: empty_trash} (owner). */
    public function bulk(Request $request): JsonResponse
    {
        $action = $request->input('action');

        if ($action === 'reorder') {
            $ids = $request->validate(['orderedIds' => ['required', 'array'], 'orderedIds.*' => ['string']])['orderedIds'];
            DB::transaction(function () use ($ids) {
                foreach (array_values($ids) as $index => $id) {
                    Package::withTrashed()->whereKey($id)->update(['sort_order' => $index]);
                }
                $this->logger->log('PACKAGES_REORDERED', 'Packages Reordered', 'packages', 'packages', '*', 'Updated package display sequence');
            });

            return response()->json(['success' => true, 'data' => ['message' => 'Reordered successfully']]);
        }

        if ($action === 'empty_trash') {
            $this->requireOwner($request);
            $trashed = Package::onlyTrashed()->withCount('bookings')->get();
            $blocked = $trashed->where('bookings_count', '>', 0);
            $purgeable = $trashed->where('bookings_count', 0);

            DB::transaction(function () use ($purgeable) {
                foreach ($purgeable as $package) {
                    $package->forceDelete();
                    $this->media->deleteStoredImage($package->image);
                }
                $this->logger->log(
                    'PACKAGES_TRASH_EMPTIED', 'Packages Trash Emptied', 'packages', 'packages', '*',
                    "Emptied {$purgeable->count()} trashed packages permanently"
                );
            });

            return response()->json(['success' => true, 'data' => [
                'deleted' => $purgeable->count(),
                'kept_with_bookings' => $blocked->pluck('id')->values(),
            ]]);
        }

        throw new ApiException('INVALID_ACTION', 'Unknown package action.', 400, 'errors.invalid_action');
    }

    /**
     * Moves a package to the trash (restorable for 30 days). With ?permanent=true
     * deletes it for good, refused while bookings reference it.
     */
    public function destroy(Request $request, Package $package): JsonResponse
    {
        $bookingCount = $package->bookings()->count();

        if ($request->query('permanent') === 'true') {
            if ($bookingCount > 0) {
                throw new ApiException(
                    'PACKAGE_HAS_BOOKINGS',
                    'This package has active or historic bookings and cannot be deleted. Please hide or archive it instead to preserve client records.',
                    409,
                    'errors.package_has_bookings'
                );
            }

            DB::transaction(function () use ($package) {
                $package->forceDelete();
                $this->logger->log(
                    'PACKAGE_PURGED', 'Package Permanently Deleted', 'packages', 'packages', $package->id,
                    "Permanently purged \"{$package->display_name}\"", $package->toArray()
                );
            });
            $this->media->deleteStoredImage($package->image);

            return response()->json(['success' => true, 'data' => ['message' => 'Package permanently deleted.']]);
        }

        DB::transaction(function () use ($package) {
            $package->delete();
            $this->logger->log(
                'PACKAGE_TRASHED', 'Package Moved to Trash', 'packages', 'packages', $package->id,
                "Moved \"{$package->display_name}\" to trash (retention: 30 days)",
                ['deleted_at' => null], ['deleted_at' => $package->deleted_at?->toIso8601ZuluString()]
            );
        });

        return response()->json(['success' => true, 'data' => [
            'message' => 'Package moved to trash. It can be restored within 30 days.',
            'has_bookings' => $bookingCount > 0,
            'booking_count' => $bookingCount,
        ]]);
    }

    private function updateFields(Request $request, Package $package): JsonResponse
    {
        $data = $this->validated($request, creating: false);

        $changedPrice = collect(self::PRICE_FIELDS)
            ->filter(fn ($f) => array_key_exists($f, $data) && $this->differs($package->$f, $data[$f]));
        if ($changedPrice->isNotEmpty() && ! $request->user()->isOwner()) {
            throw new ApiException('FORBIDDEN', 'Only the Studio Owner can change package prices.', 403, 'errors.forbidden');
        }

        $before = $package->toArray();
        $oldImage = $package->image;

        DB::transaction(function () use ($package, $data, $before) {
            $package->fill($data)->save();

            $statusOnly = array_keys($data) === ['status'];
            $this->logger->log(
                $statusOnly ? 'PACKAGE_STATUS_CHANGED' : 'PACKAGE_UPDATED',
                $statusOnly ? ($package->status === 'hidden' ? 'Package Hidden' : 'Package Activated') : 'Package Updated',
                'packages', 'packages', $package->id,
                $statusOnly
                    ? "Changed status of package {$package->id} to {$package->status}"
                    : "Updated package \"{$package->display_name}\" ({$package->price_display})",
                $before, $package->toArray()
            );
        });

        if ($oldImage !== $package->image) {
            $this->media->deleteStoredImage($oldImage);
        }

        return response()->json(['success' => true, 'data' => $package->fresh()]);
    }

    private function duplicate(Request $request, Package $source): JsonResponse
    {
        $newId = $request->validate(['newId' => ['nullable', 'string', 'max:64', 'regex:/^[a-z0-9][a-z0-9_-]*$/i', 'unique:packages,id']])['newId']
            ?? $source->id.'-copy-'.Str::lower(Str::random(4));

        $copy = DB::transaction(function () use ($source, $newId) {
            $name = $source->name;
            $copy = $source->replicate(['deleted_at'])->fill([
                'id' => $newId,
                'code' => $this->uniqueCode(),
                'display_name' => "{$source->display_name} (Copy)",
                'name' => [
                    'en' => ($name['en'] ?? $source->display_name).' (Copy)',
                    'om' => ($name['om'] ?? '') !== '' ? "{$name['om']} (Garagalcha)" : '',
                    'am' => ($name['am'] ?? '') !== '' ? "{$name['am']} (ቅጅ)" : '',
                ],
                'status' => 'active',
                'sort_order' => (Package::withTrashed()->max('sort_order') ?? 0) + 1,
            ]);
            $copy->save();

            $this->logger->log(
                'PACKAGE_DUPLICATED', 'Package Duplicated', 'packages', 'packages', $copy->id,
                "Duplicated \"{$source->display_name}\" as \"{$copy->display_name}\"",
                null, $copy->toArray()
            );

            return $copy;
        });

        return response()->json(['success' => true, 'data' => $copy->fresh()]);
    }

    private function restore(Package $package): JsonResponse
    {
        DB::transaction(function () use ($package) {
            $package->restore();
            $this->logger->log(
                'PACKAGE_RESTORED', 'Package Restored', 'packages', 'packages', $package->id,
                "Restored \"{$package->display_name}\" from trash to active catalog"
            );
        });

        return response()->json(['success' => true, 'data' => $package->fresh()]);
    }

    private function validated(Request $request, bool $creating): array
    {
        $req = $creating ? 'required' : 'sometimes';
        $i18n = fn (string $field) => [
            $field => [$creating ? 'nullable' : 'sometimes', 'array'],
            "$field.en" => ['nullable', 'string', 'max:255'],
            "$field.om" => ['nullable', 'string', 'max:255'],
            "$field.am" => ['nullable', 'string', 'max:255'],
        ];

        $data = $request->validate([
            'id' => [$creating ? 'nullable' : 'prohibited', 'string', 'max:64', 'regex:/^[a-z0-9][a-z0-9_-]*$/i', 'unique:packages,id'],
            'display_name' => [$req, 'string', 'max:255'],
            ...$i18n('name'),
            ...$i18n('description'),
            'tagline' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'price_birr' => [$req, 'numeric', 'min:0'],
            'price_display' => ['sometimes', 'nullable', 'string', 'max:64'],
            'deposit_display' => ['sometimes', 'nullable', 'string', 'max:64'],
            'deposit_type' => ['sometimes', 'in:fixed,percent'],
            'deposit_value' => ['sometimes', 'nullable', 'numeric', 'min:0'],
            'included_items' => ['sometimes', 'array'],
            'features' => ['sometimes', 'array'],
            'features.*' => ['string', 'max:500'],
            'deliverables' => ['sometimes', 'array'],
            'deliverables.*' => ['string', 'max:500'],
            'badge' => ['sometimes', 'in:none,popular,special'],
            'status' => ['sometimes', 'in:active,hidden,draft,archived'],
            'category' => ['sometimes', 'in:photography,bridal_salon,full_wedding,cinema,special'],
            'category_label' => ['sometimes', 'nullable', 'string', 'max:255'],
            'days_coverage' => ['sometimes', 'nullable', 'string', 'max:255'],
            'team' => ['sometimes', 'nullable', 'string', 'max:255'],
            'image' => ['sometimes', 'nullable', 'string', 'max:15000000'],
            'ideal_for' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'sort_order' => ['sometimes', 'integer'],
            'old_price' => ['sometimes', 'nullable', 'numeric', 'min:0'],
        ]);

        if (! empty($data['image'])) {
            $data['image'] = $this->media->resolveImageUrl($data['image'], 'packages');
        }

        if ($creating) {
            $name = $data['display_name'];
            $data['name'] = [
                'en' => $data['name']['en'] ?? $name,
                'om' => $data['name']['om'] ?? $name,
                'am' => $data['name']['am'] ?? $name,
            ];
            $data += [
                'description' => ['en' => '', 'om' => '', 'am' => ''],
                'included_items' => [],
                'features' => [],
                'deliverables' => [],
                'status' => 'active',
            ];
        }

        return $data;
    }

    private function differs(mixed $current, mixed $incoming): bool
    {
        if (is_numeric($current) || is_numeric($incoming)) {
            return (float) $current !== (float) $incoming || ($current === null) !== ($incoming === null);
        }

        return (string) $current !== (string) $incoming;
    }

    private function requireOwner(Request $request): void
    {
        /** @var User $user */
        $user = $request->user();
        if (! $user->isOwner()) {
            throw new ApiException('FORBIDDEN', 'Only the Studio Owner can permanently delete packages.', 403, 'errors.forbidden');
        }
    }

    private function uniqueCode(): string
    {
        do {
            $code = 'PKG-'.strtoupper(Str::random(6));
        } while (Package::withTrashed()->where('code', $code)->exists());

        return $code;
    }
}
