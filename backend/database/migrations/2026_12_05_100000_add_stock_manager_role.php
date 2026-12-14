<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Stock Manager: a new employee job (employees, invitations) and login role (users).
 * Stock managers run Stock Management; they get no bookings, customers, payments, Finance or payroll.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (DB::getDriverName() !== 'mysql') {
            return;
        }
        DB::statement("ALTER TABLE employees MODIFY role ENUM('camera_man','makeup_artist','receptionist','cleaner','stock_manager') NOT NULL");
        DB::statement("ALTER TABLE employee_invitations MODIFY role ENUM('camera_man','makeup_artist','receptionist','cleaner','stock_manager') NOT NULL");
        DB::statement("ALTER TABLE users MODIFY role ENUM('owner','receptionist','staff','stock_manager') NOT NULL DEFAULT 'staff'");
    }

    public function down(): void
    {
        if (DB::getDriverName() !== 'mysql') {
            return;
        }
        // Stock managers become staff logins and cleaners' job list no longer has them: keep the people, change the job.
        DB::table('users')->where('role', 'stock_manager')->update(['role' => 'staff']);
        DB::table('employees')->where('role', 'stock_manager')->update(['role' => 'cleaner']);
        DB::table('employee_invitations')->where('role', 'stock_manager')->update(['role' => 'cleaner']);
        DB::statement("ALTER TABLE users MODIFY role ENUM('owner','receptionist','staff') NOT NULL DEFAULT 'staff'");
        DB::statement("ALTER TABLE employee_invitations MODIFY role ENUM('camera_man','makeup_artist','receptionist','cleaner') NOT NULL");
        DB::statement("ALTER TABLE employees MODIFY role ENUM('camera_man','makeup_artist','receptionist','cleaner') NOT NULL");
    }
};
