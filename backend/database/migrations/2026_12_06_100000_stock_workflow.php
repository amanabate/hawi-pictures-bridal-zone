<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Stock workflow:
 *  - stock_usage_reasons: usage reasons the owner and stock managers manage (was a fixed list). Each says how
 *    the stock leaves the shelf: used, damaged, wasted, lost or expired.
 *  - stock_usages.reason → reason_id.
 *  - stock_movements: new types "wasted" and "lost"; movement_date (the day it happened, which can be earlier
 *    than when it was recorded) and booking_id (related booking, for usage).
 *  - products.low_stock_threshold: optional per-product alert level, set by the owner outside the product form
 *    (falls back to the studio-wide level).
 */
return new class extends Migration
{
    private const REASONS = [
        // old enum value => [name, movement type]
        'makeup_service' => ['Makeup Service', 'usage'],
        'hair_service' => ['Hair Service', 'usage'],
        'cleaning' => ['Cleaning', 'usage'],
        'photography' => ['Photography', 'usage'],
        'general' => ['General Salon Usage', 'usage'],
        'damaged' => ['Damaged', 'damaged'],
        '__wasted' => ['Wasted', 'wasted'],
        'expired' => ['Expired', 'expired'],
        'other' => ['Other', 'usage'],
    ];

    public function up(): void
    {
        Schema::create('stock_usage_reasons', function (Blueprint $table) {
            $table->id();
            $table->string('name', 100)->unique();
            $table->enum('movement_type', ['usage', 'damaged', 'wasted', 'lost', 'expired'])->default('usage');
            $table->boolean('is_active')->default(true);
            $table->unsignedSmallInteger('sort_order')->default(0);
            $table->timestamps();
        });
        $now = now();
        $ids = [];
        $i = 0;
        foreach (self::REASONS as $old => [$name, $type]) {
            $ids[$old] = DB::table('stock_usage_reasons')->insertGetId(['name' => $name, 'movement_type' => $type, 'sort_order' => $i++, 'created_at' => $now, 'updated_at' => $now]);
        }

        Schema::table('stock_usages', function (Blueprint $table) {
            $table->foreignId('reason_id')->nullable()->after('booking_id')->constrained('stock_usage_reasons')->restrictOnDelete();
        });
        foreach ($ids as $old => $id) {
            DB::table('stock_usages')->where('reason', $old)->update(['reason_id' => $id]);
        }
        Schema::table('stock_usages', function (Blueprint $table) {
            $table->dropColumn('reason');
        });

        if (DB::getDriverName() === 'mysql') {
            DB::statement("ALTER TABLE stock_movements MODIFY type ENUM('initial','purchase','usage','return','damaged','wasted','lost','expired','adjustment','reversal') NOT NULL");
        }
        Schema::table('stock_movements', function (Blueprint $table) {
            $table->date('movement_date')->nullable()->after('description');
            $table->string('booking_id', 64)->nullable()->after('employee_id');
            $table->foreign('booking_id')->references('id')->on('bookings')->nullOnDelete()->cascadeOnUpdate();
            $table->index('movement_date');
        });
        // Existing rows: the day they were recorded (Addis Ababa, UTC+3), and the booking of their usage.
        if (DB::getDriverName() === 'mysql') {
            DB::statement('UPDATE stock_movements SET movement_date = DATE(created_at + INTERVAL 3 HOUR) WHERE movement_date IS NULL');
            DB::statement("UPDATE stock_movements m JOIN stock_usages u ON m.source_type = 'stock_usage' AND m.source_id = u.id SET m.booking_id = u.booking_id, m.movement_date = u.usage_date");
            DB::statement("UPDATE stock_movements m JOIN stock_purchases p ON m.source_type = 'stock_purchase' AND m.source_id = p.id SET m.movement_date = p.purchase_date");
        }

        Schema::table('products', function (Blueprint $table) {
            $table->decimal('low_stock_threshold', 12, 3)->nullable()->after('quantity');
        });
    }

    public function down(): void
    {
        Schema::table('products', function (Blueprint $table) {
            $table->dropColumn('low_stock_threshold');
        });
        Schema::table('stock_movements', function (Blueprint $table) {
            $table->dropForeign(['booking_id']);
            $table->dropIndex(['movement_date']);
            $table->dropColumn(['movement_date', 'booking_id']);
        });
        if (DB::getDriverName() === 'mysql') {
            DB::table('stock_movements')->whereIn('type', ['wasted', 'lost'])->update(['type' => 'damaged']);
            DB::statement("ALTER TABLE stock_movements MODIFY type ENUM('initial','purchase','usage','return','damaged','expired','adjustment','reversal') NOT NULL");
        }

        Schema::table('stock_usages', function (Blueprint $table) {
            $table->enum('reason', ['makeup_service', 'hair_service', 'cleaning', 'photography', 'general', 'damaged', 'expired', 'other'])->default('other')->after('booking_id');
        });
        $map = [];
        foreach (DB::table('stock_usage_reasons')->get() as $r) {
            $old = array_search($r->name, array_map(fn ($v) => $v[0], self::REASONS), true);
            $map[$r->id] = $old && ! str_starts_with($old, '__') ? $old : ($r->movement_type === 'expired' ? 'expired' : ($r->movement_type === 'usage' ? 'other' : 'damaged'));
        }
        foreach ($map as $id => $old) {
            DB::table('stock_usages')->where('reason_id', $id)->update(['reason' => $old]);
        }
        Schema::table('stock_usages', function (Blueprint $table) {
            $table->dropConstrainedForeignId('reason_id');
        });
        Schema::dropIfExists('stock_usage_reasons');
    }
};
