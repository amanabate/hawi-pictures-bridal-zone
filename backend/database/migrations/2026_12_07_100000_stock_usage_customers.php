<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Who received the service: stock usage (and its stock movement) links to the existing customer record.
 *  - stock_usages / stock_movements: customer_id, plus the employee's and customer's names as they were when
 *    recorded (history keeps reading the same even if a name is later changed).
 *  - stock_usage_reasons.requires_customer: service reasons (makeup, hair, photography) need the employee
 *    and the bride/customer; cleaning, damage and the like do not.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('stock_usage_reasons', function (Blueprint $table) {
            $table->boolean('requires_customer')->default(false)->after('movement_type');
        });
        DB::table('stock_usage_reasons')->whereIn('name', ['Makeup Service', 'Hair Service', 'Photography'])->update(['requires_customer' => true]);

        foreach (['stock_usages', 'stock_movements'] as $t) {
            Schema::table($t, function (Blueprint $table) {
                $table->foreignId('customer_id')->nullable()->after('booking_id')->constrained('customers')->nullOnDelete();
                $table->string('employee_name')->nullable()->after('customer_id');
                $table->string('customer_name')->nullable()->after('employee_name');
                $table->index(['customer_id', 'id']);
            });
        }

        // Existing records: the customer of their booking, and today's names.
        if (DB::getDriverName() === 'mysql') {
            DB::statement('UPDATE stock_usages u JOIN bookings b ON b.id = u.booking_id SET u.customer_id = b.customer_id WHERE u.customer_id IS NULL');
            DB::statement('UPDATE stock_usages u JOIN customers c ON c.id = u.customer_id SET u.customer_name = c.full_name');
            DB::statement('UPDATE stock_usages u JOIN employees e ON e.id = u.employee_id SET u.employee_name = e.full_name');
            DB::statement("UPDATE stock_movements m JOIN stock_usages u ON m.source_type = 'stock_usage' AND m.source_id = u.id SET m.customer_id = u.customer_id, m.customer_name = u.customer_name");
            DB::statement('UPDATE stock_movements m JOIN employees e ON e.id = m.employee_id SET m.employee_name = e.full_name');
        }
    }

    public function down(): void
    {
        foreach (['stock_movements', 'stock_usages'] as $t) {
            Schema::table($t, function (Blueprint $table) {
                // The key first: the (customer_id, id) index serves it.
                $table->dropForeign(['customer_id']);
                $table->dropIndex(['customer_id', 'id']);
                $table->dropColumn(['customer_id', 'employee_name', 'customer_name']);
            });
        }
        Schema::table('stock_usage_reasons', function (Blueprint $table) {
            $table->dropColumn('requires_customer');
        });
    }
};
