<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Removes date capacity: daily/period limits, date overrides, blocked dates,
 * the waitlist for full dates and the owner "over capacity" flag on bookings.
 * Every date can now take any number of bookings.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::dropIfExists('capacity_rules');
        Schema::dropIfExists('capacity_overrides');
        Schema::dropIfExists('blocked_dates');
        Schema::dropIfExists('waitlist');

        Schema::table('bookings', function (Blueprint $table) {
            $table->dropColumn(['is_overridden_by_owner', 'override_reason']);
        });
    }

    /** Recreates the empty tables and columns; their former rows are not restored. */
    public function down(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->boolean('is_overridden_by_owner')->default(false)->after('notification_method');
            $table->text('override_reason')->nullable()->after('is_overridden_by_owner');
        });

        Schema::create('capacity_rules', function (Blueprint $table) {
            $table->string('id', 32)->primary();
            $table->unsignedInteger('default_per_day');
            $table->unsignedInteger('morning_limit');
            $table->unsignedInteger('afternoon_limit');
            $table->unsignedInteger('evening_limit');
            $table->json('per_weekday');
            $table->json('service_limits');
            $table->unsignedInteger('expiration_hours')->default(48);
            $table->json('telegram_templates');
            $table->timestamps();
        });

        Schema::create('capacity_overrides', function (Blueprint $table) {
            $table->date('date')->primary();
            $table->unsignedInteger('max_per_day');
            $table->unsignedInteger('max_per_period')->nullable();
            $table->text('note')->nullable();
            $table->timestamps();
        });

        Schema::create('blocked_dates', function (Blueprint $table) {
            $table->id();
            $table->date('date')->unique();
            $table->text('reason');
            $table->timestamps();
        });

        Schema::create('waitlist', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('customer_name');
            $table->string('phone', 20);
            $table->string('telegram_username', 32)->nullable();
            $table->date('preferred_date')->index();
            $table->enum('preferred_period', ['morning', 'afternoon', 'evening', 'full_day'])->default('full_day');
            $table->string('package_id', 64)->nullable();
            $table->string('package_name')->nullable();
            $table->text('notes')->nullable();
            $table->enum('status', ['waiting', 'contacted', 'resolved'])->default('waiting')->index();
            $table->timestamps();
        });
    }
};
