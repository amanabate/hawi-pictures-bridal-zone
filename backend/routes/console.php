<?php

use App\Services\HoldExpiry;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;
use Minishlink\WebPush\VAPID;

// Expire 48h payment holds and past-date pending bookings (run `php artisan schedule:work`, or cron `schedule:run`).
Schedule::call(fn () => app(HoldExpiry::class)->run())
    ->name('expire-bookings')
    ->everyFifteenMinutes()
    ->withoutOverlapping();

// One-time setup for admin push notifications: prints a VAPID key pair for backend/.env.
Artisan::command('hawi:vapid-keys', function () {
    $keys = VAPID::createVapidKeys();
    $this->info('Add these to backend/.env (keep the private key secret), then run `php artisan config:clear`:');
    $this->line('VAPID_PUBLIC_KEY='.$keys['publicKey']);
    $this->line('VAPID_PRIVATE_KEY='.$keys['privateKey']);
    $this->line('VAPID_SUBJECT=mailto:you@example.com');
    $this->comment('Changing the keys later disconnects every subscribed device; each must turn notifications on again.');
})->purpose('Generate VAPID keys for Web Push notifications');
