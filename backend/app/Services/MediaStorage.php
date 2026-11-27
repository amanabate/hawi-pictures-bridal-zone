<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Payment;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;

/**
 * Payment screenshots (private disk, served via short-lived signed URLs) and
 * gallery images (public disk). Uploads are identified by magic bytes, never
 * by the client-supplied name or MIME type.
 */
class MediaStorage
{
    private const IMAGE_TYPES = [
        'jpg' => 'image/jpeg',
        'png' => 'image/png',
        'webp' => 'image/webp',
    ];

    public function storeScreenshot(UploadedFile $file): string
    {
        $bytes = $this->readUpload($file, config('hawi.uploads.screenshot_max_kb'), 'Payment screenshot');
        $ext = $this->detectImage($bytes) ?? throw new ApiException(
            'INVALID_FILE_TYPE',
            'Screenshot must be a valid JPG, PNG, or WEBP image file.',
            400,
            'validation.invalid_file_type'
        );

        $path = 'receipts/'.Str::uuid().'.'.$ext;
        Storage::disk('local')->put($path, $bytes);

        return $path;
    }

    /**
     * Accepts a remote/relative URL (stored as-is) or a base64 data URL from the
     * admin uploader (decoded, validated and written to the public disk under $folder).
     */
    public function resolveImageUrl(string $url, string $folder = 'gallery'): string
    {
        if (! str_starts_with($url, 'data:')) {
            if (! preg_match('#^(https?://|/)#i', $url)) {
                throw new ApiException('INVALID_URL', 'Media URL must be an http(s) link or a site path.', 400, 'validation.invalid_url');
            }

            return $url;
        }

        if (! preg_match('#^data:image/[a-z+]+;base64,(.+)$#is', $url, $m)) {
            throw new ApiException('INVALID_FILE_TYPE', 'Only JPG, PNG, or WEBP images can be uploaded.', 400, 'validation.invalid_file_type');
        }

        $bytes = base64_decode($m[1], true);
        if ($bytes === false) {
            throw new ApiException('INVALID_FILE_TYPE', 'The uploaded image data is corrupt.', 400, 'validation.invalid_file_type');
        }
        if (strlen($bytes) > config('hawi.uploads.gallery_max_kb') * 1024) {
            throw new ApiException('FILE_TOO_LARGE', 'Image exceeds the 10MB maximum size.', 400, 'validation.file_too_large');
        }

        $ext = $this->detectImage($bytes) ?? throw new ApiException(
            'INVALID_FILE_TYPE',
            'Only JPG, PNG, or WEBP images can be uploaded.',
            400,
            'validation.invalid_file_type'
        );

        $path = $folder.'/'.Str::uuid().'.'.$ext;
        Storage::disk('public')->put($path, $bytes);

        return '/storage/'.$path;
    }

    /** Removes an image this service stored; bundled and external URLs are left alone. */
    public function deleteStoredImage(?string $url): void
    {
        if ($url && preg_match('#^/storage/(gallery|packages)/[^/]+$#', $url)) {
            Storage::disk('public')->delete(substr($url, strlen('/storage/')));
        }
    }

    /**
     * URL the admin UI can load the screenshot from. Bundled site images are
     * public; uploaded receipts get a relative signed URL valid for 15 minutes.
     */
    public function screenshotUrl(Payment $payment): ?string
    {
        $path = $payment->screenshot_path;
        if (! $path) {
            return null;
        }
        if (str_starts_with($path, '/images/') || preg_match('#^https?://#', $path)) {
            return $path;
        }

        return URL::temporarySignedRoute(
            'files.screenshot',
            now()->addSeconds(config('hawi.uploads.screenshot_url_ttl_seconds')),
            ['payment' => $payment->id],
            absolute: false
        );
    }

    public function screenshotMime(string $path): string
    {
        return self::IMAGE_TYPES[pathinfo($path, PATHINFO_EXTENSION)] ?? 'application/octet-stream';
    }

    private function readUpload(UploadedFile $file, int $maxKb, string $label): string
    {
        if (! $file->isValid()) {
            throw new ApiException('UPLOAD_FAILED', "$label upload failed.", 400, 'validation.upload_failed');
        }
        if ($file->getSize() > $maxKb * 1024) {
            throw new ApiException(
                'FILE_TOO_LARGE',
                "$label file exceeds maximum size of ".intdiv($maxKb, 1024).'MB.',
                400,
                'validation.file_too_large'
            );
        }

        return (string) file_get_contents($file->getRealPath());
    }

    /** @return string|null file extension when the bytes are JPEG, PNG or WEBP */
    private function detectImage(string $bytes): ?string
    {
        if (strlen($bytes) < 12) {
            return null;
        }

        return match (true) {
            str_starts_with($bytes, "\xFF\xD8\xFF") => 'jpg',
            str_starts_with($bytes, "\x89PNG\r\n\x1A\n") => 'png',
            str_starts_with($bytes, 'RIFF') && substr($bytes, 8, 4) === 'WEBP' => 'webp',
            default => null,
        };
    }
}
