<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Bookings, payments, waitlist, reviews and the booking-code sequence.
 */
return new class extends Migration
{
    public function up(): void
    {
        // MySQL has no sequences; one row per named counter, incremented under a row lock.
        Schema::create('sequences', function (Blueprint $table) {
            $table->string('name', 64)->primary();
            $table->unsignedBigInteger('value')->default(0);
        });

        Schema::create('bookings', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('booking_code', 40)->unique();
            $table->string('customer_name');
            $table->string('phone', 20)->index();
            $table->string('telegram_username', 32)->nullable();
            $table->boolean('phone_only')->default(false);
            $table->enum('language', ['en', 'om', 'am'])->default('om');
            $table->string('package_id', 64);
            $table->string('package_name_snapshot');
            $table->decimal('package_price_snapshot', 12, 2);
            $table->string('package_price_display', 64)->nullable();
            $table->decimal('deposit_amount_snapshot', 12, 2)->nullable();
            $table->string('deposit_display', 64)->nullable();
            $table->date('event_date');
            $table->enum('period', ['morning', 'afternoon', 'evening', 'full_day'])->default('full_day');
            $table->string('time_of_day')->nullable();   // label chosen in the UI, e.g. "Morning (8:00 AM - 12:00 PM)"
            $table->string('venue')->default('');
            $table->string('city')->default('Addis Ababa');
            $table->text('notes')->nullable();
            $table->enum('status', ['pending', 'confirmed', 'completed', 'rejected', 'cancelled', 'expired'])->default('pending');
            $table->enum('payment_status', ['unpaid', 'deposit_submitted', 'deposit_paid', 'fully_paid', 'refunded'])->default('deposit_submitted');
            $table->string('payment_method', 32)->default('telebirr');
            $table->string('payment_method_label')->nullable();
            $table->text('status_reason')->nullable();
            $table->text('rejection_reason')->nullable();
            $table->text('cancellation_reason')->nullable();
            $table->timestamp('hold_expires_at')->nullable()->index();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('assigned_staff_id')->nullable()->constrained('users')->nullOnDelete();
            $table->json('assigned_staff_names')->nullable();
            $table->timestamp('notified_at')->nullable();
            $table->string('notified_by')->nullable();
            $table->enum('notification_method', ['telegram', 'phone_call', 'copied'])->nullable();
            $table->boolean('is_overridden_by_owner')->default(false);
            $table->text('override_reason')->nullable();
            $table->text('admin_private_notes')->nullable();
            $table->timestamps();

            $table->foreign('package_id')->references('id')->on('packages')->restrictOnDelete()->cascadeOnUpdate();
            $table->index(['event_date', 'status']);
            $table->index('status');
            $table->index('created_at');
        });

        Schema::create('payments', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('booking_id', 64);
            $table->enum('kind', ['deposit', 'balance', 'refund'])->default('deposit');
            $table->decimal('amount', 12, 2);
            $table->string('method', 32)->default('telebirr');
            $table->string('reference_number', 128)->index();
            $table->string('screenshot_path', 2048)->nullable();
            $table->enum('status', ['submitted', 'verified', 'rejected'])->default('submitted');
            $table->boolean('is_duplicate_ref')->default(false);
            $table->text('note')->nullable();
            $table->foreignId('verified_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('verified_at')->nullable();
            $table->foreignId('recorded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->foreign('booking_id')->references('id')->on('bookings')->cascadeOnDelete()->cascadeOnUpdate();
            $table->index(['booking_id', 'kind']);
        });

        Schema::create('waitlist', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('customer_name');
            $table->string('phone', 20);
            $table->string('telegram_username', 32)->nullable();
            $table->date('preferred_date')->index();
            $table->enum('preferred_period', ['morning', 'afternoon', 'evening', 'full_day'])->default('full_day');
            // Not a foreign key: entries may reference packages that were later removed.
            $table->string('package_id', 64)->nullable();
            $table->string('package_name')->nullable();
            $table->text('notes')->nullable();
            $table->enum('status', ['waiting', 'contacted', 'resolved'])->default('waiting')->index();
            $table->timestamps();
        });

        Schema::create('reviews', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('booking_id', 64)->nullable();
            $table->string('customer_name');
            $table->unsignedTinyInteger('rating');
            $table->text('text');
            $table->enum('status', ['pending', 'approved', 'hidden'])->default('pending')->index();
            $table->timestamps();

            $table->foreign('booking_id')->references('id')->on('bookings')->nullOnDelete()->cascadeOnUpdate();
        });

        if (DB::getDriverName() === 'mysql') {
            DB::statement("ALTER TABLE bookings ADD CONSTRAINT chk_bookings_phone CHECK (phone REGEXP '^09[0-9]{8}$')");
            DB::statement('ALTER TABLE bookings ADD CONSTRAINT chk_bookings_price CHECK (package_price_snapshot >= 0)');
            DB::statement('ALTER TABLE payments ADD CONSTRAINT chk_payments_amount CHECK (amount >= 0)');
            DB::statement("ALTER TABLE waitlist ADD CONSTRAINT chk_waitlist_phone CHECK (phone REGEXP '^09[0-9]{8}$')");
            DB::statement('ALTER TABLE reviews ADD CONSTRAINT chk_reviews_rating CHECK (rating BETWEEN 1 AND 5)');
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('reviews');
        Schema::dropIfExists('waitlist');
        Schema::dropIfExists('payments');
        Schema::dropIfExists('bookings');
        Schema::dropIfExists('sequences');
    }
};
