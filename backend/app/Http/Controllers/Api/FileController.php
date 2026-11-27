<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Payment;
use App\Services\MediaStorage;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

class FileController extends Controller
{
    /** Streams a private payment screenshot; the route requires a valid signature. */
    public function screenshot(Payment $payment, MediaStorage $media): StreamedResponse
    {
        $path = $payment->screenshot_path;
        abort_unless($path && str_starts_with($path, 'receipts/') && Storage::disk('local')->exists($path), 404);

        return Storage::disk('local')->response($path, null, [
            'Content-Type' => $media->screenshotMime($path),
            'Cache-Control' => 'private, max-age=900',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }
}
