<?php

use App\Services\HoldExpiry;
use Illuminate\Support\Facades\Schedule;

// Expire 48h payment holds and past-date pending bookings (run `php artisan schedule:work`, or cron `schedule:run`).
Schedule::call(fn () => app(HoldExpiry::class)->run())
    ->name('expire-bookings')
    ->everyFifteenMinutes()
    ->withoutOverlapping();
