<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        // Already applied under its earlier file name (2026_12_01_000000_…): nothing to do.
        if (Schema::hasColumn('products', 'amount_unit')) {
            return;
        }
        Schema::table('products', function (Blueprint $table) {
            // Add the new amount_unit column
            $table->string('amount_unit', 50)->after('category_id');
            
            // Make unit_id nullable temporarily for migration
            $table->unsignedBigInteger('unit_id')->nullable()->change();
        });
        
        // Copy unit names to amount_unit for existing products
        DB::statement("
            UPDATE products 
            SET amount_unit = (
                SELECT COALESCE(abbreviation, name) 
                FROM stock_units 
                WHERE stock_units.id = products.unit_id
            )
            WHERE unit_id IS NOT NULL
        ");
        
        Schema::table('products', function (Blueprint $table) {
            // Drop the old unit_id column and foreign key
            $table->dropForeign(['unit_id']);
            $table->dropColumn('unit_id');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('products', function (Blueprint $table) {
            // Add back unit_id
            $table->foreignId('unit_id')->nullable()->after('category_id')->constrained('stock_units');
        });
        
        Schema::table('products', function (Blueprint $table) {
            // Remove amount_unit
            $table->dropColumn('amount_unit');
        });
    }
};
