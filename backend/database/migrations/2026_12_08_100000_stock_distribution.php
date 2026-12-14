<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Stock distribution to employees, and returns.
 *
 * - stock_usages.kind: "distribution" = products the stock team hands to an employee (they hold them until
 *   used or returned); "usage" = older records of products used up (kept as history).
 * - stock_returns: products an employee hands back; they go back on the shelf.
 * - stock_movements: new types "distribution" and "employee_return".
 *
 * An employee holds: Σ distributions − Σ returns (per product).
 * Store stock: initial + purchases + returns − distributions − damaged/wasted/lost ± corrections.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('stock_usages', function (Blueprint $table) {
            $table->enum('kind', ['usage', 'distribution'])->default('usage')->after('id');
            $table->index(['kind', 'employee_id', 'product_id']);
        });

        Schema::create('stock_returns', function (Blueprint $table) {
            $table->id();
            $table->foreignId('product_id')->constrained('products')->restrictOnDelete();
            $table->foreignId('employee_id')->constrained('employees')->restrictOnDelete();
            $table->string('employee_name');                       // as it was when recorded
            $table->decimal('quantity', 12, 3);
            $table->decimal('unit_cost', 12, 2)->nullable();
            $table->string('reason', 500)->nullable();
            $table->date('return_date');
            $table->uuid('request_id')->nullable()->unique();      // a double-submitted form saves once
            $table->foreignId('recorded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['employee_id', 'product_id']);
            $table->index('return_date');
        });
        if (DB::getDriverName() === 'mysql') {
            DB::statement('ALTER TABLE stock_returns ADD CONSTRAINT chk_return_positive CHECK (quantity > 0)');
            DB::statement("ALTER TABLE stock_movements MODIFY type ENUM('initial','purchase','usage','distribution','employee_return','return','damaged','wasted','lost','expired','adjustment','reversal') NOT NULL");
        }

        // A distribution names who received it; one form submission is saved once.
        Schema::table('stock_usages', function (Blueprint $table) {
            $table->unique('request_id', 'stock_usages_request_unique');
        });
    }

    public function down(): void
    {
        Schema::table('stock_usages', function (Blueprint $table) {
            $table->dropUnique('stock_usages_request_unique');
        });
        if (DB::getDriverName() === 'mysql') {
            DB::table('stock_movements')->where('type', 'distribution')->update(['type' => 'usage']);
            DB::table('stock_movements')->where('type', 'employee_return')->update(['type' => 'adjustment']);
            DB::statement("ALTER TABLE stock_movements MODIFY type ENUM('initial','purchase','usage','return','damaged','wasted','lost','expired','adjustment','reversal') NOT NULL");
        }
        Schema::dropIfExists('stock_returns');
        Schema::table('stock_usages', function (Blueprint $table) {
            $table->dropIndex(['kind', 'employee_id', 'product_id']);
            $table->dropColumn('kind');
        });
    }
};
