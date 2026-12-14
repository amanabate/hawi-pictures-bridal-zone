<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        // Stock alert settings, read once per request.
        $this->app->scoped(\App\Support\StockSettings::class);
    }

    public function boot(): void
    {
        // Booking submissions: 5 per minute per IP (plus a per-phone limit in the controller).
        RateLimiter::for('bookings', fn (Request $request) => Limit::perMinute(config('hawi.booking.rate_limit_per_minute'))->by($request->ip()));

        // Review form.
        RateLimiter::for('public-forms', fn (Request $request) => Limit::perMinute(10)->by($request->ip()));

        // Booking status lookups need code + phone; limit guessing.
        RateLimiter::for('public-lookup', fn (Request $request) => Limit::perMinute(20)->by($request->ip()));

        // Admin sign-in: per IP and per identifier, to slow password/PIN guessing.
        RateLimiter::for('admin-login', fn (Request $request) => [
            Limit::perMinute(10)->by('ip:'.$request->ip()),
            Limit::perMinute(5)->by('id:'.strtolower((string) ($request->input('identifier') ?? $request->input('role') ?? ''))),
        ]);
    }
}
