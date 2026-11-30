<?php

return [
    /*
    | Business timezone. "Today", past-date checks and booking holds are all
    | evaluated in Addis Ababa time regardless of the server's own timezone.
    */
    'timezone' => 'Africa/Addis_Ababa',

    /*
    | Legacy PIN sign-in (POST /api/admin/auth). A role's PIN login is disabled
    | while its PIN is unset; there are deliberately no built-in defaults.
    */
    'admin_pins' => [
        'owner' => env('ADMIN_OWNER_PIN'),
        'receptionist' => env('ADMIN_RECEPTIONIST_PIN'),
        'staff' => env('ADMIN_STAFF_PIN'),
    ],

    /*
    | Demo mode enables POST /api/admin/bookings/reset-demo, which deletes all
    | bookings and reloads the demo set. Never enable it on a live studio.
    */
    'demo_mode' => (bool) env('HAWI_DEMO_MODE', false),

    /*
    | Shared secret for /api/cron/expire-bookings when called by an external
    | scheduler (Authorization: Bearer <secret>). The built-in Laravel scheduler
    | does not need it.
    */
    'cron_secret' => env('CRON_SECRET'),

    'telegram' => [
        'bot_token' => env('TELEGRAM_BOT_TOKEN'),
        'owner_chat_id' => env('TELEGRAM_OWNER_CHAT_ID'),
    ],

    /*
    | Web Push (VAPID) for the admin "Notify me about new bookings" alerts.
    | Generate a key pair once with `php artisan hawi:vapid-keys`. Push stays
    | disabled while either key is empty. The subject is a mailto: or https:
    | URL that push services can use to contact the sender.
    */
    'push' => [
        'public_key' => env('VAPID_PUBLIC_KEY'),
        'private_key' => env('VAPID_PRIVATE_KEY'),
        'subject' => env('VAPID_SUBJECT') ?: env('APP_URL', 'http://localhost'),
    ],

    'uploads' => [
        'screenshot_max_kb' => 10 * 1024,
        'gallery_max_kb' => 10 * 1024,
        'screenshot_url_ttl_seconds' => 900,
    ],

    'booking' => [
        'rate_limit_per_minute' => 5,
        'reminder_after_hours' => 24,
        // How long an unpaid (pending) booking is held before it expires automatically.
        'hold_hours' => (int) env('HAWI_HOLD_HOURS', 48),
    ],
];
