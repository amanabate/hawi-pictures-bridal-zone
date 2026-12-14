<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Employee portals.
 *
 * - customers: one record per client (phone is unique). Bookings link to it, so the receptionist can
 *   register a client before they book and update contact details in one place.
 * - booking_assignments: which employee (camera man / makeup artist) works on which booking, with
 *   their own progress: pending → in_progress → completed (who completed it, when, and a note).
 * - notifications: Laravel's standard database notifications (in-app inbox for every login).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('customers', function (Blueprint $table) {
            $table->id();
            $table->string('full_name');
            $table->string('phone', 20)->unique();
            $table->string('telegram_username', 32)->nullable();
            $table->string('email')->nullable();
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index('full_name');
        });

        Schema::table('bookings', function (Blueprint $table) {
            $table->foreignId('customer_id')->nullable()->after('id')->constrained('customers')->nullOnDelete();
        });

        Schema::create('booking_assignments', function (Blueprint $table) {
            $table->id();
            $table->string('booking_id', 64);
            $table->foreignId('employee_id')->constrained()->cascadeOnDelete();
            $table->enum('role', ['camera_man', 'makeup_artist']);       // the job done on this booking
            $table->enum('status', ['pending', 'in_progress', 'completed'])->default('pending');
            $table->foreignId('assigned_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('started_at')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->foreignId('completed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->text('completion_note')->nullable();
            $table->timestamps();

            $table->foreign('booking_id')->references('id')->on('bookings')->cascadeOnDelete()->cascadeOnUpdate();
            $table->unique(['booking_id', 'employee_id']);               // one assignment per person per booking
            $table->index(['employee_id', 'status']);
            $table->index('status');
        });

        Schema::create('notifications', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('type');
            $table->morphs('notifiable');
            $table->text('data');
            $table->timestamp('read_at')->nullable();
            $table->timestamps();
            $table->index(['notifiable_type', 'notifiable_id', 'read_at']);
        });

        $this->backfill();
    }

    /** Existing data: customers from bookings, assignments from staff names, receptionist logins. */
    private function backfill(): void
    {
        $now = now();

        // One customer per phone, named after their latest booking.
        $latest = DB::table('bookings')->orderBy('created_at')->get(['id', 'phone', 'customer_name', 'telegram_username', 'created_by', 'created_at']);
        foreach ($latest->groupBy('phone') as $phone => $rows) {
            $last = $rows->last();
            $id = DB::table('customers')->insertGetId([
                'full_name' => $last->customer_name,
                'phone' => $phone,
                'telegram_username' => $rows->pluck('telegram_username')->filter()->last(),
                'created_by' => $rows->first()->created_by,
                'created_at' => $rows->first()->created_at ?? $now,
                'updated_at' => $now,
            ]);
            DB::table('bookings')->whereIn('id', $rows->pluck('id'))->update(['customer_id' => $id]);
        }

        // Staff names already on bookings → assignments, when the name matches an active camera man / makeup artist.
        $people = DB::table('employees')->where('status', 'active')->whereIn('role', ['camera_man', 'makeup_artist'])
            ->get(['id', 'full_name', 'role'])->keyBy(fn ($e) => mb_strtolower(trim($e->full_name)));
        if ($people->isNotEmpty()) {
            foreach (DB::table('bookings')->whereNotNull('assigned_staff_names')->get(['id', 'assigned_staff_names', 'status']) as $b) {
                foreach ((array) json_decode($b->assigned_staff_names, true) as $name) {
                    $e = $people->get(mb_strtolower(trim((string) $name)));
                    if ($e) {
                        DB::table('booking_assignments')->insertOrIgnore([
                            'booking_id' => $b->id, 'employee_id' => $e->id, 'role' => $e->role,
                            'status' => $b->status === 'completed' ? 'completed' : 'pending',
                            'completed_at' => $b->status === 'completed' ? $now : null,
                            'created_at' => $now, 'updated_at' => $now,
                        ]);
                    }
                }
            }
        }

        // Receptionist employees sign in with the receptionist role (customers, bookings, payments).
        $userIds = DB::table('employees')->where('role', 'receptionist')->whereNotNull('user_id')->pluck('user_id');
        DB::table('users')->whereIn('id', $userIds)->where('role', 'staff')->update(['role' => 'receptionist']);
    }

    public function down(): void
    {
        $userIds = DB::table('employees')->where('role', 'receptionist')->whereNotNull('user_id')->pluck('user_id');
        DB::table('users')->whereIn('id', $userIds)->where('role', 'receptionist')->update(['role' => 'staff']);

        Schema::dropIfExists('notifications');
        Schema::dropIfExists('booking_assignments');
        Schema::table('bookings', function (Blueprint $table) {
            $table->dropConstrainedForeignId('customer_id');
        });
        Schema::dropIfExists('customers');
    }
};
