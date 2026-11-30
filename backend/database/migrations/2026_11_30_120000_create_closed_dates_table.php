<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Days the studio takes no customer bookings (holidays, studio events).
 * The per-day booking limit itself lives in site_settings (daily_booking_limit).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('closed_dates', function (Blueprint $table) {
            $table->date('date')->primary();
            $table->string('reason', 255)->nullable();
            $table->foreignId('closed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('closed_dates');
    }
};
