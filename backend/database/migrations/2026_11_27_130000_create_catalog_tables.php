<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Catalog tables: packages, services, gallery items.
 *
 * Packages and gallery items merge the two models the old app kept separately:
 * the API rows (multilingual name/description/included_items, deposit rules)
 * and the admin/UI model (tagline, display price, features, deliverables...).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('packages', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('code', 40)->unique();
            $table->string('display_name');
            $table->json('name');                  // {en, om, am}
            $table->json('description');           // {en, om, am}
            $table->text('tagline')->nullable();
            $table->decimal('price_birr', 12, 2);
            $table->string('price_display', 64)->nullable();
            $table->string('deposit_display', 64)->nullable();
            $table->enum('deposit_type', ['fixed', 'percent'])->default('fixed');
            $table->decimal('deposit_value', 12, 2)->nullable();
            $table->json('included_items');        // [{en, om, am}]
            $table->json('features');              // string[]
            $table->json('deliverables');          // string[]
            $table->enum('badge', ['none', 'popular', 'special'])->default('none');
            $table->enum('status', ['active', 'hidden', 'draft', 'archived'])->default('active');
            $table->enum('category', ['photography', 'bridal_salon', 'full_wedding', 'cinema', 'special'])->default('full_wedding');
            $table->string('category_label')->nullable();
            $table->string('days_coverage')->nullable();
            $table->string('team')->nullable();
            $table->string('image', 2048)->nullable();
            $table->text('ideal_for')->nullable();
            $table->integer('sort_order')->default(0)->index();
            $table->decimal('old_price', 12, 2)->nullable();
            $table->timestamp('discount_ends_at')->nullable();
            $table->softDeletes();
            $table->timestamps();

            $table->index(['status', 'deleted_at']);
        });

        Schema::create('services', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->json('name');
            $table->json('description');
            $table->string('image_url', 2048);
            $table->decimal('starting_price', 12, 2)->nullable();
            $table->integer('sort_order')->default(0);
            $table->boolean('is_visible')->default(true);
            $table->timestamps();

            $table->index(['is_visible', 'sort_order']);
        });

        Schema::create('gallery_items', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->enum('category', ['wedding', 'bridal', 'makeup', 'traditional', 'studio'])->default('wedding');
            $table->enum('type', ['image', 'video_link'])->default('image');
            $table->string('url', 2048);
            $table->string('video_embed_url', 2048)->nullable();
            $table->string('title')->default('');
            $table->json('caption');               // {en, om, am}
            $table->text('description')->nullable();
            $table->json('description_i18n')->nullable(); // {en, om, am}
            $table->string('alt_text')->default('');
            $table->string('album_name')->nullable();
            $table->boolean('is_featured')->default(false);
            $table->boolean('is_visible')->default(true);
            $table->integer('sort_order')->default(0);
            $table->softDeletes();
            $table->timestamps();

            $table->index(['category', 'is_visible', 'deleted_at']);
            $table->index('sort_order');
        });

        if (DB::getDriverName() === 'mysql') {
            DB::statement('ALTER TABLE packages ADD CONSTRAINT chk_packages_price CHECK (price_birr >= 0)');
            DB::statement('ALTER TABLE packages ADD CONSTRAINT chk_packages_deposit CHECK (deposit_value IS NULL OR deposit_value >= 0)');
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('gallery_items');
        Schema::dropIfExists('services');
        Schema::dropIfExists('packages');
    }
};
