<?php

use App\Http\Controllers\Api\Admin;
use App\Http\Controllers\Api\CronController;
use App\Http\Controllers\Api\FileController;
use App\Http\Controllers\Api\PublicApi;
use App\Http\Controllers\Api\ServerDateController;
use Illuminate\Support\Facades\Route;

/*
| Response envelope for every endpoint:
|   success: {success: true, data, meta?}
|   failure: {success: false, error: {code, messageKey?, message}}
*/

Route::get('server-date', ServerDateController::class);

// ---------------------------------------------------------------- Public site
Route::prefix('public')->group(function () {
    Route::get('packages', [PublicApi\CatalogController::class, 'packages']);
    Route::get('services', [PublicApi\CatalogController::class, 'services']);
    Route::get('gallery', [PublicApi\CatalogController::class, 'gallery']);
    Route::get('settings/public', [PublicApi\CatalogController::class, 'settings']);
    Route::get('availability', PublicApi\AvailabilityController::class)->middleware('throttle:60,1');
    Route::get('reviews', [PublicApi\ReviewController::class, 'index']);
    Route::get('bookings/check', [PublicApi\BookingController::class, 'check'])->middleware('throttle:public-lookup');

    Route::post('bookings', [PublicApi\BookingController::class, 'store'])->middleware('throttle:bookings');

    // Employee invitation links (single use, expiring)
    Route::get('invitations/{token}', [PublicApi\InvitationController::class, 'show'])->middleware('throttle:public-lookup')->where('token', '[A-Za-z0-9]{20,100}');
    Route::post('invitations/{token}/accept', [PublicApi\InvitationController::class, 'accept'])->middleware('throttle:public-forms')->where('token', '[A-Za-z0-9]{20,100}');
    Route::post('reviews', [PublicApi\ReviewController::class, 'store'])->middleware('throttle:public-forms');
});

// ----------------------------------------------------------------- Admin area
Route::prefix('admin')->group(function () {
    Route::post('login', [Admin\AuthController::class, 'login'])->middleware('throttle:admin-login');
    Route::post('auth', [Admin\AuthController::class, 'pin'])->middleware('throttle:admin-login');

    // Booking policies are read by the public booking form; only the owner may change them.
    Route::get('settings', [Admin\SettingsController::class, 'show']);

    Route::middleware('auth:sanctum')->group(function () {
        Route::post('logout', [Admin\AuthController::class, 'logout']);
        Route::get('me', [Admin\AuthController::class, 'me']);
        Route::post('profile/change-password', [Admin\ProfileController::class, 'changePassword']);

        // Staff see only bookings assigned to them (enforced in the controller).
        Route::get('bookings', [Admin\BookingController::class, 'index']);

        Route::middleware('role:owner,receptionist')->group(function () {
            Route::post('bookings', [Admin\BookingController::class, 'store']);
            Route::post('bookings/expire', [Admin\BookingController::class, 'expire']);
            Route::patch('bookings/{booking}', [Admin\BookingController::class, 'update']);
            Route::get('bookings/{booking}/screenshot', [Admin\BookingController::class, 'screenshot']);

            Route::get('packages', [Admin\PackageController::class, 'index']);
            Route::patch('packages', [Admin\PackageController::class, 'bulk']);
            Route::patch('packages/{package}', [Admin\PackageController::class, 'update'])->withTrashed();

            Route::get('gallery', [Admin\GalleryController::class, 'index']);
            Route::post('gallery', [Admin\GalleryController::class, 'store']);
            Route::patch('gallery', [Admin\GalleryController::class, 'bulk']);
            Route::patch('gallery/{galleryItem}', [Admin\GalleryController::class, 'update'])->withTrashed();

            // Booking days: daily limit (owner only, checked inside) and closed days.
            Route::get('schedule', [Admin\ScheduleController::class, 'show']);
            Route::put('schedule/limit', [Admin\ScheduleController::class, 'updateLimit']);
            Route::post('schedule/closed-dates', [Admin\ScheduleController::class, 'close']);
            Route::delete('schedule/closed-dates/{date}', [Admin\ScheduleController::class, 'reopen'])->where('date', '\d{4}-\d{2}-\d{2}');
            Route::put('schedule/day-limits/{date}', [Admin\ScheduleController::class, 'setDayLimit'])->where('date', '\d{4}-\d{2}-\d{2}');
            Route::delete('schedule/day-limits/{date}', [Admin\ScheduleController::class, 'clearDayLimit'])->where('date', '\d{4}-\d{2}-\d{2}');

            // Browser push alerts for new bookings (this device's subscription).
            Route::get('push/key', [Admin\PushSubscriptionController::class, 'key']);
            Route::post('push/subscriptions', [Admin\PushSubscriptionController::class, 'store']);
            Route::delete('push/subscriptions', [Admin\PushSubscriptionController::class, 'destroy']);
            Route::post('push/test', [Admin\PushSubscriptionController::class, 'test'])->middleware('throttle:public-forms');

            Route::get('activity-log', Admin\ActivityLogController::class);
            Route::get('reports', Admin\ReportController::class);
            Route::get('employees/directory', [Admin\EmployeeController::class, 'directory']);
            Route::get('finance', Admin\FinanceController::class);
            Route::get('finance/payments', Admin\PaymentLedgerController::class);
        });

        Route::middleware('role:owner')->group(function () {
            // My Employees: employees, invitations and salaries
            Route::get('employees', [Admin\EmployeeController::class, 'index']);
            Route::post('employees', [Admin\EmployeeController::class, 'store']);
            Route::get('employees/stats', [Admin\EmployeeController::class, 'stats']);
            Route::get('employees/{employee}', [Admin\EmployeeController::class, 'show'])->whereNumber('employee');
            Route::patch('employees/{employee}', [Admin\EmployeeController::class, 'update'])->whereNumber('employee');
            Route::post('employees/{employee}/salary', [Admin\EmployeeController::class, 'changeSalary'])->whereNumber('employee');
            Route::get('employees/{employee}/salary-month', [Admin\SalaryController::class, 'employeeMonth'])->whereNumber('employee');
            Route::get('salaries', [Admin\SalaryController::class, 'month']);
            Route::post('salaries/{salaryMonth}/transactions', [Admin\SalaryController::class, 'record'])->whereNumber('salaryMonth');
            Route::get('employee-invitations', [Admin\InvitationController::class, 'index']);
            Route::post('employee-invitations', [Admin\InvitationController::class, 'store']);
            Route::post('employee-invitations/{invitation}/resend', [Admin\InvitationController::class, 'resend'])->whereNumber('invitation');
            Route::post('employee-invitations/{invitation}/revoke', [Admin\InvitationController::class, 'revoke'])->whereNumber('invitation');

            Route::delete('bookings/{booking}', [Admin\BookingController::class, 'destroy']);
            Route::post('bookings/reset-demo', [Admin\BookingController::class, 'resetDemo']);

            Route::post('packages', [Admin\PackageController::class, 'store']);
            Route::delete('packages/{package}', [Admin\PackageController::class, 'destroy'])->withTrashed();

            Route::put('settings', [Admin\SettingsController::class, 'update']);
            Route::put('studio-contact', [Admin\StudioContactController::class, 'update']);
        });
    });
});

// --------------------------------------------------------------- Scheduling
Route::match(['get', 'post'], 'cron/expire-bookings', CronController::class);

// Private payment screenshots, reachable only through short-lived signed URLs.
Route::get('files/screenshots/{payment}', [FileController::class, 'screenshot'])
    ->name('files.screenshot')
    ->middleware('signed:relative');
