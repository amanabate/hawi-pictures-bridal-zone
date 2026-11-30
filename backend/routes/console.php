<?php

use App\Services\HoldExpiry;
use App\Services\SalaryService;
use App\Support\StudioClock;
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

// New month: create this month's salary records for active employees (once; existing records are kept).
Schedule::call(fn () => app(SalaryService::class)->openMonth(StudioClock::now()->startOfMonth()))
    ->name('open-salary-month')
    ->dailyAt('00:10')
    ->timezone('Africa/Addis_Ababa');

// Tomorrow's appointments: reminders to the desk and to the assigned employees (once a day).
Schedule::call(fn () => app(\App\Services\AppointmentReminders::class)->run())
    ->name('appointment-reminders')
    ->dailyAt('18:00')
    ->timezone('Africa/Addis_Ababa');

// Products in stock that expire soon or have expired: alert the owner (one open alert per product).
Schedule::call(fn () => app(\App\Services\StockService::class)->checkExpiries())
    ->name('stock-expiry-alerts')
    ->dailyAt('07:00')
    ->timezone('Africa/Addis_Ababa');
