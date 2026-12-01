<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Simpler stock: products are name, category, unit, purchase price, quantity and description.
 *
 * Removed: suppliers (table and links from products and purchases), product code (SKU), selling price and
 * minimum stock level. Without a minimum there is no "low stock"; out-of-stock and expiry alerts stay.
 * products.expiry_date stays: it is filled from purchase batches (Stock Purchases keep batch and expiry)
 * and drives the expiry alerts; it is not entered on the product form.
 *
 * Purchases, usage, history, alerts and Finance expenses are untouched.
 */
return new class extends Migration
{
    public function up(): void
    {
        // Low-stock alerts cannot happen any more; close any that are open.
        DB::table('stock_alerts')->where('type', 'low_stock')->whereNull('resolved_at')->update(['resolved_at' => now()]);

        Schema::table('products', function (Blueprint $table) {
            $table->dropConstrainedForeignId('supplier_id');
            $table->dropUnique(['sku']);
        });
        if (DB::getDriverName() === 'mysql') {
            DB::statement('ALTER TABLE products DROP CHECK chk_products_prices');
        }
        Schema::table('products', function (Blueprint $table) {
            $table->dropColumn(['sku', 'selling_price', 'min_stock']);
            $table->unique(['category_id', 'name']); // one product name per category
        });
        if (DB::getDriverName() === 'mysql') {
            DB::statement('ALTER TABLE products ADD CONSTRAINT chk_products_price CHECK (purchase_price >= 0)');
        }

        Schema::table('stock_purchases', function (Blueprint $table) {
            $table->dropConstrainedForeignId('supplier_id');
        });
        Schema::dropIfExists('suppliers');
    }

    public function down(): void
    {
        Schema::create('suppliers', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('contact_person')->nullable();
            $table->string('phone', 20)->nullable();
            $table->string('email')->nullable();
            $table->string('address', 500)->nullable();
            $table->text('notes')->nullable();
            $table->boolean('is_active')->default(true);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index('name');
        });
        Schema::table('stock_purchases', function (Blueprint $table) {
            $table->foreignId('supplier_id')->nullable()->after('reference')->constrained('suppliers')->nullOnDelete();
        });
        if (DB::getDriverName() === 'mysql' && DB::selectOne("SELECT COUNT(*) AS n FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND CONSTRAINT_NAME = 'chk_products_price'")->n) {
            DB::statement('ALTER TABLE products DROP CHECK chk_products_price');
        }
        // The (category_id, name) unique index also serves the category foreign key; give the key its own index first.
        Schema::table('products', function (Blueprint $table) {
            $table->index('category_id', 'products_category_id_index');
        });
        Schema::table('products', function (Blueprint $table) {
            $table->dropUnique(['category_id', 'name']);
            $table->string('sku', 40)->nullable()->after('id');
            $table->decimal('selling_price', 12, 2)->nullable()->after('purchase_price');
            $table->decimal('min_stock', 12, 3)->default(0)->after('quantity');
            $table->foreignId('supplier_id')->nullable()->after('min_stock')->constrained('suppliers')->nullOnDelete();
        });
        DB::table('products')->orderBy('id')->get(['id'])->each(fn ($p) => DB::table('products')->where('id', $p->id)->update(['sku' => sprintf('PRD-%04d', $p->id)]));
        Schema::table('products', function (Blueprint $table) {
            $table->unique('sku');
        });
        if (DB::getDriverName() === 'mysql') {
            DB::statement('ALTER TABLE products ADD CONSTRAINT chk_products_prices CHECK (purchase_price >= 0 AND min_stock >= 0)');
        }
    }
};
