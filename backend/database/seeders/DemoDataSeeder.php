<?php

namespace Database\Seeders;

use App\Models\Booking;
use App\Models\Package;
use App\Models\WaitlistEntry;
use Carbon\CarbonImmutable;
use Illuminate\Database\Seeder;

/**
 * The sample bookings and waitlist entry the admin dashboard previously
 * showed from browser storage. Loaded for local/demo installs only.
 */
class DemoDataSeeder extends Seeder
{
    use SeedData;

    private const PAYMENT_CODES = [
        'telebirr' => 'telebirr', 'commercial bank' => 'cbe', 'cbe' => 'cbe', 'abyssinia' => 'abyssinia',
        'dashen' => 'dashen', 'awash' => 'awash', 'cash' => 'cash',
    ];

    public function run(): void
    {
        $this->seedBookings();

        foreach ($this->seedData('demo_waitlist') as $entry) {
            WaitlistEntry::firstOrCreate(['id' => $entry['id']], [
                'customer_name' => $entry['fullName'],
                'phone' => $entry['phone'],
                'telegram_username' => $entry['telegramUsername'] ?? null,
                'preferred_date' => $entry['eventDate'],
                'package_id' => $entry['packageId'] ?? null,
                'package_name' => $entry['packageName'] ?? null,
                'notes' => $entry['notes'] ?? null,
                'status' => $entry['status'],
                'created_at' => CarbonImmutable::parse($entry['createdAt']),
            ]);
        }
    }

    public function seedBookings(): void
    {
        foreach ($this->seedData('demo_bookings') as $b) {
            if (Booking::whereKey($b['id'])->exists()) {
                continue;
            }

            $status = strtolower($b['status']);
            $package = Package::withTrashed()->find($b['packageId']);
            $notified = $b['notificationStatus']['notified'] ?? false;
            $createdAt = CarbonImmutable::parse($b['createdAt']);
            $method = collect(self::PAYMENT_CODES)->first(fn ($code, $needle) => str_contains(strtolower($b['paymentMethod']), $needle)) ?? 'cash';
            $deposit = $package?->depositAmount() ?? round($b['priceNumeric'] * 0.3);
            $reason = $b['rejectionReason'] ?? $b['cancellationReason'] ?? null;

            $booking = Booking::create([
                'id' => $b['id'],
                'booking_code' => $b['bookingCode'],
                'customer_name' => $b['fullName'],
                'phone' => $b['phone'],
                'telegram_username' => $b['telegramUsername'] ?? null,
                'phone_only' => (bool) ($b['isPhoneOnly'] ?? false),
                'language' => $b['clientLanguage'] ?? 'om',
                'package_id' => $b['packageId'],
                'package_name_snapshot' => $b['packageName'],
                'package_price_snapshot' => $b['priceNumeric'],
                'package_price_display' => $b['packagePrice'],
                'deposit_amount_snapshot' => $deposit,
                'deposit_display' => $b['depositRequired'] ?: null,
                'event_date' => $b['eventDate'],
                'period' => Booking::periodFromLabel($b['timeOfDay']),
                'time_of_day' => $b['timeOfDay'],
                'venue' => $b['venue'] ?? '',
                'notes' => $b['notes'] ?: null,
                'status' => $status,
                'payment_status' => in_array($status, ['confirmed', 'completed'], true) ? 'deposit_paid' : 'deposit_submitted',
                'payment_method' => $method,
                'payment_method_label' => $b['paymentMethod'],
                'status_reason' => $reason,
                'rejection_reason' => $b['rejectionReason'] ?? null,
                'cancellation_reason' => $b['cancellationReason'] ?? null,
                'hold_expires_at' => $status === 'pending' ? $createdAt->addHours(48) : null,
                'assigned_staff_names' => $b['assignedStaff'] ?? null,
                'notified_at' => $notified ? CarbonImmutable::parse($b['notificationStatus']['notifiedAt']) : null,
                'notified_by' => $notified ? $b['notificationStatus']['notifiedBy'] : null,
                'notification_method' => $notified ? $b['notificationStatus']['method'] : null,
                'is_overridden_by_owner' => (bool) ($b['isOverriddenByOwner'] ?? false),
                'admin_private_notes' => $b['adminNotes'] ?? null,
                'created_at' => $createdAt,
                'updated_at' => $createdAt,
            ]);

            $booking->payments()->create([
                'kind' => 'deposit',
                'amount' => $deposit,
                'method' => $method,
                'reference_number' => 'DEMO-'.$b['bookingCode'],
                'screenshot_path' => $b['paymentScreenshot'] ?? null,
                'status' => match ($status) {
                    'confirmed', 'completed' => 'verified',
                    'rejected' => 'rejected',
                    default => 'submitted',
                },
            ]);
        }
    }
}
