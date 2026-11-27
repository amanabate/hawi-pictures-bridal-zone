<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\QueryException;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Capacity rules/overrides/blocked dates, key-value site settings and the
 * insert-only activity log.
 */
return new class extends Migration
{
    public function up(): void
    {
        // Single row (id = 'default') holding the studio-wide capacity configuration.
        Schema::create('capacity_rules', function (Blueprint $table) {
            $table->string('id', 32)->primary();
            $table->unsignedInteger('default_per_day');
            $table->unsignedInteger('morning_limit');
            $table->unsignedInteger('afternoon_limit');
            $table->unsignedInteger('evening_limit');
            $table->json('per_weekday');           // {"0": n, ..., "6": n}; 0 = Sunday
            $table->json('service_limits');        // {photographyTeams, makeupArtists, studioSessions}
            $table->unsignedInteger('expiration_hours')->default(48);
            $table->json('telegram_templates');    // {en, om, am}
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

        Schema::create('site_settings', function (Blueprint $table) {
            $table->string('key', 64)->primary();
            $table->json('value');
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::create('activity_log', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('actor_name')->default('System');
            $table->string('action', 64);
            $table->string('title');
            $table->enum('category', ['packages', 'gallery', 'bookings', 'system']);
            $table->string('entity', 64);
            $table->string('entity_id', 64);
            $table->text('details');
            $table->json('before')->nullable();
            $table->json('after')->nullable();
            $table->string('ip_address', 45)->nullable();
            $table->timestamp('created_at')->useCurrent();

            $table->index('created_at');
            $table->index(['entity', 'entity_id']);
        });

        if (DB::getDriverName() === 'mysql') {
            DB::statement('ALTER TABLE capacity_rules ADD CONSTRAINT chk_capacity_rules_day CHECK (default_per_day >= 1)');

            // The audit log is append-only. (ON DELETE SET NULL from users updates actor_id
            // through the FK action, which MySQL does not route through triggers.)
            try {
                foreach (array_filter(array_map('trim', explode(';', $this->triggerSql()))) as $statement) {
                    DB::unprepared($statement);
                }
            } catch (QueryException $e) {
                // 1419: binary logging is on and this user lacks SUPER. The model still refuses
                // updates/deletes; an administrator can add the triggers from the SQL file.
                if (($e->errorInfo[1] ?? null) !== 1419) {
                    throw $e;
                }
                fwrite(STDERR, "\n  WARN  activity_log triggers not created (MySQL needs SUPER with binary logging).\n"
                    ."        Run once as an administrator: sudo mysql <database> < database/sql/activity_log_triggers.sql\n\n");
            }
        }
    }

    /** Trigger statements, without the SQL comments, from database/sql/activity_log_triggers.sql. */
    private function triggerSql(): string
    {
        $sql = file_get_contents(database_path('sql/activity_log_triggers.sql'));

        return preg_replace('/^--.*$/m', '', $sql);
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'mysql') {
            DB::unprepared('DROP TRIGGER IF EXISTS trg_activity_log_no_update');
            DB::unprepared('DROP TRIGGER IF EXISTS trg_activity_log_no_delete');
        }

        Schema::dropIfExists('activity_log');
        Schema::dropIfExists('site_settings');
        Schema::dropIfExists('blocked_dates');
        Schema::dropIfExists('capacity_overrides');
        Schema::dropIfExists('capacity_rules');
    }
};
