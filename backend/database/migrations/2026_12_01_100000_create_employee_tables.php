<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Employees, invitations and monthly salaries.
 *
 * - employees: one per person, optionally linked to a login (users, role "staff").
 * - employee_salary_rates: every salary the employee has had, with the date it applies from.
 *   Rows are only ever added, never changed, so past months keep their salary.
 * - employee_salary_months: one row per employee per month (unique), holding that month's salary.
 * - salary_transactions: every advance, payment, withdrawal or adjustment, against one month.
 * - employee_invitations: single-use, expiring links; only a hash of the token is searchable.
 */
return new class extends Migration
{
    public function up(): void
    {
        // Employees created without an email address still get a login (phone or username).
        Schema::table('users', function (Blueprint $table) {
            $table->string('email')->nullable()->change();
        });

        Schema::create('employees', function (Blueprint $table) {
            $table->id();
            $table->string('employee_code', 16)->unique();           // EMP-0001
            $table->foreignId('user_id')->nullable()->unique()->constrained()->nullOnDelete();
            $table->string('full_name');
            $table->string('phone', 20)->unique();
            $table->string('email')->nullable()->unique();
            $table->enum('role', ['camera_man', 'makeup_artist', 'receptionist', 'cleaner'])->index();
            $table->enum('status', ['active', 'inactive', 'suspended'])->default('active')->index();
            $table->date('start_date');
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::create('employee_salary_rates', function (Blueprint $table) {
            $table->id();
            $table->foreignId('employee_id')->constrained()->cascadeOnDelete();
            $table->decimal('amount', 12, 2);
            $table->date('effective_from');
            $table->string('reason', 255)->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['employee_id', 'effective_from']);
        });

        Schema::create('employee_salary_months', function (Blueprint $table) {
            $table->id();
            $table->foreignId('employee_id')->constrained()->cascadeOnDelete();
            $table->date('month');                                     // first day of the month
            $table->decimal('base_salary', 12, 2);                     // salary applicable to this month
            $table->timestamps();
            $table->unique(['employee_id', 'month']);                  // never two records for one month
        });

        Schema::create('salary_transactions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('salary_month_id')->constrained('employee_salary_months')->cascadeOnDelete();
            $table->foreignId('employee_id')->constrained()->cascadeOnDelete();
            $table->enum('type', ['advance', 'payment', 'withdrawal', 'adjustment']);
            // Payouts are positive; adjustments may be negative (deduction) or positive (bonus).
            $table->decimal('amount', 12, 2);
            $table->date('transaction_date');
            $table->string('method', 32)->nullable();
            $table->text('description')->nullable();
            $table->uuid('request_id')->nullable()->unique();         // stops a double-submitted form
            $table->foreignId('recorded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['salary_month_id', 'type']);
        });

        Schema::create('employee_invitations', function (Blueprint $table) {
            $table->id();
            $table->string('invitee_name');
            $table->string('phone', 20)->nullable();
            $table->string('email')->nullable();
            $table->enum('role', ['camera_man', 'makeup_artist', 'receptionist', 'cleaner']);
            $table->decimal('proposed_salary', 12, 2);
            $table->char('token_hash', 64)->unique();                  // sha256 of the link token
            $table->text('token_encrypted');                           // so the owner can copy the link again
            $table->enum('status', ['pending', 'accepted', 'revoked'])->default('pending')->index();
            $table->timestamp('expires_at');
            $table->timestamp('accepted_at')->nullable();
            $table->timestamp('revoked_at')->nullable();
            $table->unsignedInteger('send_count')->default(1);
            $table->timestamp('last_sent_at')->nullable();
            $table->foreignId('employee_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        if (DB::getDriverName() === 'mysql') {
            DB::statement('ALTER TABLE employee_salary_rates ADD CONSTRAINT chk_salary_rate_positive CHECK (amount >= 0)');
            DB::statement('ALTER TABLE employee_salary_months ADD CONSTRAINT chk_salary_month_positive CHECK (base_salary >= 0)');
            DB::statement('ALTER TABLE employee_invitations ADD CONSTRAINT chk_invite_salary_positive CHECK (proposed_salary >= 0)');
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('employee_invitations');
        Schema::dropIfExists('salary_transactions');
        Schema::dropIfExists('employee_salary_months');
        Schema::dropIfExists('employee_salary_rates');
        Schema::dropIfExists('employees');
        Schema::table('users', function (Blueprint $table) {
            $table->string('email')->nullable(false)->change();
        });
    }
};
