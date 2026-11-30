<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Per-day booking limits that override the studio-wide daily limit
 * (site_settings daily_booking_limit) for one date.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('day_limits', function (Blueprint $table) {
            $table->date('date')->primary();
            $table->unsignedSmallInteger('max_bookings');
            $table->foreignId('set_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('day_limits');
    }
};
