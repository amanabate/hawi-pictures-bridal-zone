<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Stock and inventory.
 *
 * - product_categories / stock_units: managed by the owner (the suggested ones below are only a start,
 *   they can be renamed or switched off).
 * - products.quantity is the running balance. It only ever changes together with a stock_movements row,
 *   inside a transaction holding a row lock on the product, so the two always agree.
 * - stock_movements: insert-only history (initial, purchase, usage, return, damaged, expired, adjustment,
 *   reversal) with the quantity before, the change and the quantity after.
 * - stock_purchases + items: one invoice with one or more products (batch number and expiry per line).
 * - stock_usages: products consumed; employee reports wait for approval before stock goes down.
 * - stock_alerts: one open alert per product and condition (low, out of stock, expiring, expired).
 * - expenses: the Finance expense ledger. A stock purchase writes exactly one row (unique source).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('product_categories', function (Blueprint $table) {
            $table->id();
            $table->string('name', 100)->unique();
            $table->string('description', 255)->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });

        Schema::create('stock_units', function (Blueprint $table) {
            $table->id();
            $table->string('name', 50)->unique();          // Pieces
            $table->string('abbreviation', 16)->nullable(); // pcs
            $table->boolean('allows_decimals')->default(false); // kilograms, liters
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });

        Schema::create('suppliers', function (Blueprint $table) {
            $table->id();
            $table->string('name');                          // company or person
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

        Schema::create('products', function (Blueprint $table) {
            $table->id();
            $table->string('sku', 40)->unique();
            $table->string('name');
            $table->foreignId('category_id')->constrained('product_categories')->restrictOnDelete();
            $table->foreignId('unit_id')->constrained('stock_units')->restrictOnDelete();
            $table->text('description')->nullable();
            $table->decimal('purchase_price', 12, 2)->default(0);   // latest cost per unit (used for value)
            $table->decimal('selling_price', 12, 2)->nullable();
            $table->decimal('quantity', 12, 3)->default(0);         // running balance, see stock_movements
            $table->decimal('min_stock', 12, 3)->default(0);
            $table->foreignId('supplier_id')->nullable()->constrained('suppliers')->nullOnDelete();
            $table->date('expiry_date')->nullable();                // nearest expiry of stock on hand
            $table->enum('status', ['active', 'inactive'])->default('active');
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['status', 'category_id']);
            $table->index('name');
        });

        Schema::create('stock_purchases', function (Blueprint $table) {
            $table->id();
            $table->string('reference', 80)->nullable();            // invoice / receipt number
            $table->foreignId('supplier_id')->nullable()->constrained('suppliers')->nullOnDelete();
            $table->date('purchase_date');
            $table->decimal('total_cost', 14, 2);
            $table->string('payment_method', 32)->nullable();
            $table->text('notes')->nullable();
            $table->uuid('request_id')->nullable()->unique();       // a double-submitted form saves once
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index('purchase_date');
        });

        Schema::create('stock_purchase_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('purchase_id')->constrained('stock_purchases')->cascadeOnDelete();
            $table->foreignId('product_id')->constrained('products')->restrictOnDelete();
            $table->decimal('quantity', 12, 3);
            $table->decimal('unit_cost', 12, 2);
            $table->decimal('line_total', 14, 2);
            $table->string('batch_number', 60)->nullable();
            $table->date('expiry_date')->nullable();
            $table->timestamps();
            $table->index(['product_id', 'expiry_date']);
        });

        Schema::create('stock_usages', function (Blueprint $table) {
            $table->id();
            $table->foreignId('product_id')->constrained('products')->restrictOnDelete();
            $table->decimal('quantity', 12, 3);
            $table->foreignId('employee_id')->nullable()->constrained('employees')->nullOnDelete();
            $table->string('booking_id', 64)->nullable();
            $table->enum('reason', ['makeup_service', 'hair_service', 'cleaning', 'photography', 'general', 'damaged', 'expired', 'other']);
            $table->date('usage_date');
            $table->text('notes')->nullable();
            // Employee reports wait for the owner; owner entries are approved at once.
            $table->enum('status', ['pending', 'approved', 'rejected'])->default('approved');
            $table->decimal('unit_cost', 12, 2)->nullable();        // product cost when approved (consumption value)
            $table->foreignId('reported_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('approved_at')->nullable();
            $table->string('rejection_reason', 500)->nullable();
            $table->uuid('request_id')->nullable();                 // shared by the lines of one report
            $table->timestamps();

            $table->foreign('booking_id')->references('id')->on('bookings')->nullOnDelete()->cascadeOnUpdate();
            $table->index(['status', 'usage_date']);
            $table->index(['employee_id', 'usage_date']);
            $table->index('request_id');
        });

        Schema::create('stock_movements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('product_id')->constrained('products')->restrictOnDelete();
            $table->enum('type', ['initial', 'purchase', 'usage', 'return', 'damaged', 'expired', 'adjustment', 'reversal']);
            $table->decimal('quantity_before', 12, 3);
            $table->decimal('quantity_change', 12, 3);              // + in, − out
            $table->decimal('quantity_after', 12, 3);
            $table->decimal('unit_cost', 12, 2)->nullable();
            $table->string('source_type', 40)->nullable();          // stock_purchase, stock_usage
            $table->unsignedBigInteger('source_id')->nullable();
            $table->string('description', 500);
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('employee_id')->nullable()->constrained('employees')->nullOnDelete();
            $table->timestamp('created_at')->useCurrent();
            $table->index(['product_id', 'id']);
            $table->index(['type', 'created_at']);
            $table->index(['source_type', 'source_id']);
        });

        Schema::create('stock_alerts', function (Blueprint $table) {
            $table->id();
            // restrict (not cascade): MySQL does not allow the generated column below on a cascading key.
            $table->foreignId('product_id')->constrained('products')->restrictOnDelete();
            $table->enum('type', ['low_stock', 'out_of_stock', 'expiring', 'expired']);
            $table->string('message', 500);
            $table->timestamp('resolved_at')->nullable();
            $table->timestamps();
            // At most one open alert per product and condition: MySQL treats NULLs as distinct, so a generated
            // "open" column carries the uniqueness.
            $table->index(['product_id', 'type', 'resolved_at']);
        });
        if (DB::getDriverName() === 'mysql') {
            DB::statement("ALTER TABLE stock_alerts ADD open_key VARCHAR(80) GENERATED ALWAYS AS (IF(resolved_at IS NULL, CONCAT(product_id, ':', type), NULL)) STORED");
            DB::statement('ALTER TABLE stock_alerts ADD UNIQUE INDEX stock_alerts_open_unique (open_key)');
            DB::statement('ALTER TABLE products ADD CONSTRAINT chk_products_quantity CHECK (quantity >= 0)');
            DB::statement('ALTER TABLE products ADD CONSTRAINT chk_products_prices CHECK (purchase_price >= 0 AND min_stock >= 0)');
            DB::statement('ALTER TABLE stock_purchase_items ADD CONSTRAINT chk_purchase_item_positive CHECK (quantity > 0 AND unit_cost >= 0)');
            DB::statement('ALTER TABLE stock_usages ADD CONSTRAINT chk_usage_positive CHECK (quantity > 0)');
        }

        // Finance: money the studio spends. One row per source (a stock purchase is recorded once).
        Schema::create('expenses', function (Blueprint $table) {
            $table->id();
            $table->string('category', 40);                          // stock_purchase, …
            $table->string('description', 500);
            $table->decimal('amount', 14, 2);
            $table->date('expense_date');
            $table->string('payment_method', 32)->nullable();
            $table->string('source_type', 40)->nullable();
            $table->unsignedBigInteger('source_id')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(['source_type', 'source_id']);
            $table->index(['category', 'expense_date']);
        });

        $now = now();
        DB::table('product_categories')->insert(array_map(fn ($name) => ['name' => $name, 'created_at' => $now, 'updated_at' => $now], [
            'Makeup Products', 'Hair Products', 'Cleaning Supplies', 'Photography Equipment and Accessories', 'Bridal Accessories', 'General Salon Supplies',
        ]));
        DB::table('stock_units')->insert(array_map(fn ($u) => ['name' => $u[0], 'abbreviation' => $u[1], 'allows_decimals' => $u[2], 'created_at' => $now, 'updated_at' => $now], [
            ['Pieces', 'pcs', false], ['Bottles', 'btl', false], ['Boxes', 'box', false], ['Packs', 'pack', false],
            ['Kilograms', 'kg', true], ['Liters', 'L', true],
        ]));
    }

    public function down(): void
    {
        foreach (['expenses', 'stock_alerts', 'stock_movements', 'stock_usages', 'stock_purchase_items', 'stock_purchases', 'products', 'suppliers', 'stock_units', 'product_categories'] as $t) {
            Schema::dropIfExists($t);
        }
    }
};
